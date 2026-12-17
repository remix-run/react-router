import { SINGLE_FETCH_REDIRECT_STATUS } from "../../lib/dom/ssr/single-fetch";
import { createRedirectErrorDigest } from "../../lib/errors";
import { injectRSCPayload } from "../../lib/rsc/html-stream/server";
import { routeRSCServerRequest } from "../../lib/rsc/server.ssr";
import { redirect } from "../../lib/router/utils";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  let promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createRSCStream({
  keepOpen = false,
  chunks = ['S1:"hello"'],
}: {
  keepOpen?: boolean;
  chunks?: string[];
} = {}) {
  let cancelled = false;
  let cancelReason: unknown;
  let stream = new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
      if (!keepOpen) {
        controller.close();
      }
    },
    cancel(reason) {
      cancelled = true;
      cancelReason = reason;
    },
  });
  return {
    stream,
    isCancelled: () => cancelled,
    cancelReason: () => cancelReason,
  };
}

async function withUnhandledRejections(run: () => Promise<void>) {
  let unhandledRejections: unknown[] = [];
  let onUnhandledRejection = (reason: unknown) =>
    unhandledRejections.push(reason);
  process.on("unhandledRejection", onUnhandledRejection);
  try {
    await run();
  } finally {
    process.off("unhandledRejection", onUnhandledRejection);
  }
  return unhandledRejections;
}

function tick() {
  return new Promise((resolve) => setTimeout(resolve, 20));
}

// Runs the pending promise jobs of the streams (write, close, then `flush()`). It uses
// no timer, so a pending `setTimeout(..., 0)` does not fire.
async function settleMicrotasks() {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
}

async function withTimeout<T>(promise: Promise<T>, message: string) {
  let timeout: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(message)), 1000);
      }),
    ]);
  } finally {
    clearTimeout(timeout!);
  }
}

async function readStream(stream: ReadableStream<Uint8Array>) {
  let reader = stream.getReader();
  let chunks: Uint8Array[] = [];

  while (true) {
    let { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
  }

  let length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  let merged = new Uint8Array(length);
  let offset = 0;
  for (let chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  return decoder.decode(merged);
}

describe("injectRSCPayload", () => {
  it("streams buffered HTML, RSC payload chunks, and the HTML trailer", async () => {
    let html = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("<html><body>"));
        controller.enqueue(encoder.encode("hi</body></html>"));
        controller.close();
      },
    });

    let result = await readStream(
      html.pipeThrough(injectRSCPayload(createRSCStream().stream)),
    );

    expect(result).toBe(
      '<html><body>hi<script>(self.__FLIGHT_DATA||=[]).push("S1:\\"hello\\"")</script></body></html>',
    );
  });

  it("adds an escaped nonce to every RSC payload script", async () => {
    let html = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("<html><body>hi</body></html>"));
        controller.close();
      },
    });

    let result = await readStream(
      html.pipeThrough(
        injectRSCPayload(
          createRSCStream({ chunks: ["first", "second"] }).stream,
          { nonce: 'test"&<>' },
        ),
      ),
    );

    expect(result).toBe(
      '<html><body>hi<script nonce="test&quot;&amp;&lt;&gt;">(self.__FLIGHT_DATA||=[]).push("first")</script><script nonce="test&quot;&amp;&lt;&gt;">(self.__FLIGHT_DATA||=[]).push("second")</script></body></html>',
    );
  });

  it("does not crash when the readable side is cancelled while a flush is pending", async () => {
    let rsc = createRSCStream({ keepOpen: true });
    let transform = injectRSCPayload(rsc.stream);
    let writer = transform.writable.getWriter();
    let reader = transform.readable.getReader();
    let reason = new Error("client aborted");

    let unhandledRejections = await withUnhandledRejections(async () => {
      // Schedule the buffered flush (`setTimeout(..., 0)`) by writing a chunk,
      // then cancel the readable side (client aborted the request) before the
      // timer fires.
      writer
        .write(encoder.encode("<html><body>hi</body></html>"))
        .catch(() => {});
      await reader.cancel(reason);

      // Let the pending flush timer fire.
      await tick();
    });

    // Without a cancel handler the pending flush enqueues into a cancelled
    // stream, and the rejection from the timer callback kills the process.
    expect(unhandledRejections).toEqual([]);
    expect(rsc.isCancelled()).toBe(true);
    expect(rsc.cancelReason()).toBe(reason);
  });

  it("does not crash when the readable side is cancelled while the RSC payload is streaming", async () => {
    let rsc = createRSCStream({ keepOpen: true });
    let transform = injectRSCPayload(rsc.stream);
    let writer = transform.writable.getWriter();
    let reader = transform.readable.getReader();
    let reason = new Error("client aborted");

    let unhandledRejections = await withUnhandledRejections(async () => {
      writer
        .write(encoder.encode("<html><body>hi</body></html>"))
        .catch(() => {});
      // Read the flushed HTML and the first RSC script chunk so the RSC
      // payload stream is being consumed, then abort.
      await reader.read();
      await reader.read();
      await reader.cancel(reason);

      await tick();
    });

    expect(unhandledRejections).toEqual([]);
    expect(rsc.isCancelled()).toBe(true);
    expect(rsc.cancelReason()).toBe(reason);
  });

  it("does not crash when the readable side is cancelled while flush waits for the RSC payload", async () => {
    let rsc = createRSCStream({ keepOpen: true });
    let transform = injectRSCPayload(rsc.stream);
    let writer = transform.writable.getWriter();
    let reader = transform.readable.getReader();
    let cancelHookSkipped = false;

    let unhandledRejections = await withUnhandledRejections(async () => {
      // A pending read removes the backpressure, as on a server. The document is written
      // and closed before the flush timer fires. `flush()` then waits for the RSC
      // payload, and only the timer starts it.
      let read = reader.read().catch(() => {});
      writer
        .write(encoder.encode("<html><body>hi</body></html>"))
        .catch(() => {});
      writer.close().catch(() => {});
      await settleMicrotasks();

      // While `flush()` runs, the Streams spec does not call the transformer's
      // `cancel()`. The flush timer stays pending.
      let cancelled = reader
        .cancel(new Error("client aborted"))
        .catch(() => {});
      await settleMicrotasks();
      cancelHookSkipped = !rsc.isCancelled();
      await tick();
      await withTimeout(cancelled, "Timed out cancelling the readable side");
      await read;
    });

    // The RSC stream stays open after the cancel only if `flush()` was in progress.
    expect(cancelHookSkipped).toBe(true);
    expect(unhandledRejections).toEqual([]);
    expect(rsc.isCancelled()).toBe(true);
  });

  it("cancels the RSC stream when the readable side is cancelled during flush while the RSC payload is still streaming", async () => {
    let rscController!: ReadableStreamDefaultController<Uint8Array>;
    let rscCancelled = false;
    let rscStream = new ReadableStream<Uint8Array>({
      start(controller) {
        rscController = controller;
        controller.enqueue(encoder.encode('S1:"hello"'));
      },
      cancel() {
        rscCancelled = true;
      },
    });
    let transform = injectRSCPayload(rscStream);
    let writer = transform.writable.getWriter();
    let reader = transform.readable.getReader();

    let unhandledRejections = await withUnhandledRejections(async () => {
      let read = reader.read().catch(() => {});
      writer
        .write(encoder.encode("<html><body>hi</body></html>"))
        .catch(() => {});
      await tick();

      writer.close().catch(() => {});
      await settleMicrotasks();
      let cancelled = reader
        .cancel(new Error("client aborted"))
        .catch(() => {});
      rscController.enqueue(encoder.encode('S2:"world"'));
      await tick();
      await withTimeout(cancelled, "Timed out cancelling the readable side");
      await read;
    });

    expect(unhandledRejections).toEqual([]);
    expect(rscCancelled).toBe(true);
  });

  it("does not wait for the RSC payload to finish when the readable side is cancelled during flush", async () => {
    // In production, the RSC stream is a tee branch. The cancel of one branch settles
    // only after the other branch is cancelled or the source closes.
    let [rscBranch] = createRSCStream({ keepOpen: true }).stream.tee();
    let transform = injectRSCPayload(rscBranch);
    let writer = transform.writable.getWriter();
    let reader = transform.readable.getReader();

    let unhandledRejections = await withUnhandledRejections(async () => {
      let read = reader.read().catch(() => {});
      writer
        .write(encoder.encode("<html><body>hi</body></html>"))
        .catch(() => {});
      writer.close().catch(() => {});
      await settleMicrotasks();

      let cancelled = reader
        .cancel(new Error("client aborted"))
        .catch(() => {});
      await tick();
      await withTimeout(cancelled, "Timed out cancelling the readable side");
      await read;
    });

    expect(unhandledRejections).toEqual([]);
  });
});

describe("routeRSCServerRequest", () => {
  it("passes a nonce to the HTML renderer and RSC payload scripts", async () => {
    let renderNonce: string | undefined;
    let response = await routeRSCServerRequest({
      request: new Request("https://remix.run/"),
      serverResponse: new Response(createRSCStream().stream),
      nonce: "test-nonce",
      createFromReadableStream: async (body) => {
        await readStream(body);
        return { type: "render" } as never;
      },
      async renderHTML(getPayload, options) {
        await getPayload();
        renderNonce = options.nonce;
        return new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode("<html><body>hi</body></html>"));
            controller.close();
          },
        });
      },
    });

    expect(renderNonce).toBe("test-nonce");
    await expect(readStream(response.body!)).resolves.toContain(
      '<script nonce="test-nonce">(self.__FLIGHT_DATA||=[]).push(',
    );
  });

  it("passes the nonce through an HTML render retry", async () => {
    let renderNonces: Array<string | undefined> = [];
    let response = await routeRSCServerRequest({
      request: new Request("https://remix.run/"),
      serverResponse: new Response(createRSCStream().stream),
      nonce: "test-nonce",
      createFromReadableStream: async (body) => {
        await readStream(body);
        return { type: "render" } as never;
      },
      async renderHTML(getPayload, options) {
        renderNonces.push(options.nonce);
        if (renderNonces.length === 1) {
          throw new Error("render failed");
        }
        await getPayload();
        return new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode("<html><body>retry</body></html>"),
            );
            controller.close();
          },
        });
      },
    });

    expect(renderNonces).toEqual(["test-nonce", "test-nonce"]);
    await expect(readStream(response.body!)).resolves.toContain(
      '<script nonce="test-nonce">(self.__FLIGHT_DATA||=[]).push(',
    );
  });

  it("does not crash when an RSC Framework document response is cancelled while payload injection has a pending flush", async () => {
    let htmlPulled = createDeferred();
    let htmlCancelled = createDeferred<unknown>();
    let response = await routeRSCServerRequest({
      request: new Request("https://remix.run/"),
      serverResponse: new Response(createRSCStream().stream),
      createFromReadableStream: async (body) => {
        await readStream(body);
        return { type: "render" } as never;
      },
      async renderHTML(getPayload) {
        await getPayload();
        let sent = false;
        return new ReadableStream<Uint8Array>({
          pull(controller) {
            if (sent) {
              return;
            }
            sent = true;
            controller.enqueue(encoder.encode("<html><body>hi</body></html>"));
            htmlPulled.resolve();
          },
          cancel(reason) {
            htmlCancelled.resolve(reason);
          },
        });
      },
    });
    let reader = response.body!.getReader();
    let reason = new Error("client aborted");

    let unhandledRejections = await withUnhandledRejections(async () => {
      let read = reader.read().catch(() => {});

      await htmlPulled.promise;
      await Promise.resolve();
      await withTimeout(
        reader.cancel(reason),
        "Timed out cancelling document response body",
      );
      await withTimeout(read, "Timed out settling pending document body read");

      await tick();
    });

    expect(unhandledRejections).toEqual([]);
    await expect(
      withTimeout(htmlCancelled.promise, "Timed out cancelling HTML stream"),
    ).resolves.toBe(reason);
  });
});

// Follows the HTML "shared declarative refresh steps" to find where a browser
// navigates for a meta refresh tag, then resolves that URL against the document.
function getMetaRefreshDestination(html: string, documentUrl: string) {
  let match = /<meta http-equiv="refresh" content="([^"]*)"/.exec(html);
  if (!match) {
    throw new Error("No meta refresh tag in response");
  }
  let content = match[1]
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

  let ws = "[\\t\\n\\f\\r ]*";
  let rest = content.replace(
    new RegExp(`^${ws}\\d*(?:\\.\\d*)?${ws}[;,]?${ws}`),
    "",
  );
  rest = rest.replace(new RegExp(`^url${ws}=${ws}`, "i"), "");
  let quote = rest[0] === '"' || rest[0] === "'" ? rest[0] : null;
  if (quote) {
    rest = rest.slice(1);
    let end = rest.indexOf(quote);
    if (end !== -1) {
      rest = rest.slice(0, end);
    }
  }
  return new URL(rest.trim(), documentUrl).href;
}

describe("routeRSCServerRequest redirects that render a meta refresh", () => {
  let documentUrl = "https://remix.run/some/page";

  // `retry` fails the first render, so the redirect is reported by the retry
  // render, which writes its own meta refresh tag. `early` reports the redirect
  // before the shell is returned, which responds with a Location header.
  // Otherwise it is reported after the shell streams, which is when the meta
  // refresh fallback is written. `unchecked` skips the validation redirect()
  // applies, to test locations that reach the renderer some other way.
  async function getRedirectResponse(
    location: string,
    {
      retry = false,
      early = false,
      unchecked = false,
      onCancel,
    }: {
      retry?: boolean;
      early?: boolean;
      unchecked?: boolean;
      onCancel?: () => void;
    } = {},
  ) {
    let digest = createRedirectErrorDigest(
      unchecked
        ? new Response(null, { status: 302, headers: { Location: location } })
        : redirect(location),
    );
    let renders = 0;
    return routeRSCServerRequest({
      request: new Request(documentUrl),
      serverResponse: new Response(createRSCStream().stream),
      createFromReadableStream: async (body) => {
        await readStream(body);
        return { type: "render" } as never;
      },
      async renderHTML(getPayload, options) {
        renders++;
        if (retry && renders === 1) {
          throw new Error("render failed");
        }
        await getPayload();
        if (early) {
          options.onError({ digest });
        }
        // React reports a redirect from a suspended boundary after the shell
        // has streamed, so the redirect is only known once the body is read.
        return new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(
              encoder.encode("<html><body>shell</body></html>"),
            );
            if (!early) {
              await new Promise((resolve) => setTimeout(resolve, 0));
              options.onError({ digest });
            }
            controller.close();
          },
          cancel() {
            onCancel?.();
          },
        });
      },
    });
  }

  async function renderRedirect(
    location: string,
    options?: Parameters<typeof getRedirectResponse>[1],
  ) {
    let response = await getRedirectResponse(location, options);
    return readStream(response.body!);
  }

  // The meta refresh must resolve to the URL a Location header resolves to. A
  // stripped leading quote would resolve to other.example instead. (An HTTP
  // redirect can also carry the original fragment forward; a meta refresh does
  // not, and the server never sees the fragment, so that is not modeled here.)
  it.each([
    "'//other.example/x",
    '"//other.example/x',
    "\f'//other.example/x",
    "\f/target",
    "details",
    "/dest?x=1#frag",
    "https://remix.run/dest?x=1",
    "https://example.com/",
  ])(
    "resolves the meta refresh for %j to the URL a Location header resolves to",
    async (location) => {
      let expected = new URL(location, documentUrl).href;
      for (let retry of [false, true]) {
        let html = await renderRedirect(location, { retry });
        expect(getMetaRefreshDestination(html, documentUrl)).toBe(expected);
      }
    },
  );

  it.each(["///other.example/path", "javascript:alert(1)"])(
    "omits the meta refresh for a rejected location %j",
    async (location) => {
      for (let retry of [false, true]) {
        let html = await renderRedirect(location, { retry, unchecked: true });
        expect(html).toContain("shell");
        expect(html).not.toContain("http-equiv");
      }
    },
  );

  it.each(["/dest?x=1#frag", "'//other.example/x"])(
    "writes the Location header as given for %j when the redirect is known before the shell",
    async (location) => {
      for (let retry of [false, true]) {
        let response = await getRedirectResponse(location, {
          retry,
          early: true,
        });
        expect(response.status).toBe(302);
        expect(response.headers.get("Location")).toBe(location);
      }
    },
  );

  it("rejects a redirect known before the shell and cancels the rendered stream", async () => {
    // An error in the retry render surfaces the original render error
    for (let [retry, message] of [
      [false, "External navigation is not allowed"],
      [true, "render failed"],
    ] as const) {
      let onCancel = jest.fn();
      await expect(
        getRedirectResponse("///other.example/path", {
          retry,
          early: true,
          unchecked: true,
          onCancel,
        }),
      ).rejects.toThrow(message);
      await tick();
      expect(onCancel).toHaveBeenCalled();
    }
  });

  function renderShell() {
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("<html><body>error</body></html>"));
        controller.close();
      },
    });
  }

  describe("a Response the renderer throws", () => {
    function throwResponse(response: Response) {
      return routeRSCServerRequest({
        request: new Request(documentUrl),
        serverResponse: new Response(createRSCStream().stream),
        createFromReadableStream: async (body) => {
          await readStream(body);
          return { type: "render" } as never;
        },
        async renderHTML() {
          throw response;
        },
      });
    }

    it("is returned as given for a redirect to an allowed location", async () => {
      let response = await throwResponse(
        new Response(null, {
          status: 302,
          headers: { Location: "'//other.example/x" },
        }),
      );
      expect(response.status).toBe(302);
      expect(response.headers.get("Location")).toBe("'//other.example/x");
    });

    it("is returned as given when it is not a redirect", async () => {
      let thrown = new Response("Not Found", { status: 404 });
      await expect(throwResponse(thrown)).resolves.toBe(thrown);
    });

    it("is rejected, with its body cancelled, for an implicit external location", async () => {
      let onCancel = jest.fn();
      let body = new ReadableStream<Uint8Array>({
        cancel() {
          onCancel();
        },
      });
      await expect(
        throwResponse(
          new Response(body, {
            status: 302,
            headers: { Location: "///other.example/path" },
          }),
        ),
      ).rejects.toThrow("External navigation is not allowed");
      await tick();
      expect(onCancel).toHaveBeenCalled();
    });
  });

  describe("a single fetch redirect payload", () => {
    function getSingleFetchRedirect(location: string) {
      return routeRSCServerRequest({
        request: new Request(documentUrl),
        serverResponse: new Response(createRSCStream().stream, {
          status: SINGLE_FETCH_REDIRECT_STATUS,
        }),
        createFromReadableStream: async (body) => {
          await readStream(body);
          return {
            type: "redirect",
            location,
            status: 302,
            reload: false,
            replace: false,
          } as never;
        },
        // Only reached when the redirect is rejected
        renderHTML: async () => renderShell(),
      });
    }

    it.each(["/dest?x=1", "'//other.example/x", "https://other.example/x"])(
      "redirects to %j with the location as given",
      async (location) => {
        let response = await getSingleFetchRedirect(location);
        expect(response.status).toBe(302);
        expect(response.headers.get("Location")).toBe(location);
      },
    );

    // The rejection falls through to the error render, as an invalid protocol
    // already did before this change
    it.each(["///other.example/path", "javascript:alert(1)"])(
      "does not redirect to the rejected location %j",
      async (location) => {
        let response = await getSingleFetchRedirect(location);
        expect(response.status).toBe(500);
        expect(response.headers.get("Location")).toBeNull();
      },
    );
  });
});
