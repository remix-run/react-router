/**
 * @jest-environment node
 */
import {
  matchRSCServerRequest,
  type RSCRouteConfigEntry,
} from "../../lib/rsc/server.rsc";

let routes: RSCRouteConfigEntry[] = [
  { id: "root", path: "/", Component: () => null },
];

type RenderOptions = {
  onError(error: unknown): string | undefined;
  signal: AbortSignal;
  temporaryReferences: unknown;
};

async function handle({
  request = new Request("https://remix.run/"),
  streamTimeout,
  generateResponse,
}: {
  request?: Request;
  streamTimeout?: number;
  generateResponse?: () => Response;
} = {}) {
  let onError = jest.fn();
  let options: RenderOptions | undefined;
  let response = await matchRSCServerRequest({
    createTemporaryReferenceSet: () => ({}),
    onError,
    request,
    routes,
    streamTimeout,
    generateResponse(match, opts) {
      options = opts;
      if (generateResponse) {
        return generateResponse();
      }
      return new Response("Encoded Flight", {
        status: match.statusCode,
        headers: match.headers,
      });
    },
  });
  return { onError, options: options!, response };
}

// The timeout is cleared a few microtasks after the consumer sees the body end
let streamCleanup = () => new Promise((resolve) => setImmediate(resolve));

describe("matchRSCServerRequest streamTimeout", () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ["setImmediate"] });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("aborts the render signal after 5000ms by default", async () => {
    let { onError, options } = await handle();
    jest.advanceTimersByTime(4999);
    expect(options.signal.aborted).toBe(false);
    jest.advanceTimersByTime(1);
    expect(options.signal.aborted).toBe(true);
    expect(options.signal.reason).toEqual(new Error("Server Timeout"));

    // React reports the abort reason, which isn't an error in the app
    expect(options.onError(options.signal.reason)).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();
  });

  test("aborts the render signal after a custom streamTimeout", async () => {
    let { options } = await handle({ streamTimeout: 100 });
    jest.advanceTimersByTime(99);
    expect(options.signal.aborted).toBe(false);
    jest.advanceTimersByTime(1);
    expect(options.signal.aborted).toBe(true);
  });

  test("aborts the render signal when the request aborts", async () => {
    let controller = new AbortController();
    let { options } = await handle({
      request: new Request("https://remix.run/", { signal: controller.signal }),
    });
    expect(options.signal.aborted).toBe(false);
    controller.abort();
    expect(options.signal.aborted).toBe(true);
    expect(options.signal.reason).toBe(controller.signal.reason);
  });

  test("clears the timeout once the response body is read", async () => {
    let { options, response } = await handle({ streamTimeout: 100 });
    expect(await response.text()).toBe("Encoded Flight");
    await streamCleanup();
    jest.advanceTimersByTime(100);
    expect(options.signal.aborted).toBe(false);
  });

  test("clears the timeout when the response body errors", async () => {
    let { response } = await handle({
      generateResponse: () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              controller.error(new Error("Render failed"));
            },
          }),
        ),
    });
    await expect(response.text()).rejects.toThrow("Render failed");
    await streamCleanup();
    expect(jest.getTimerCount()).toBe(0);
  });

  test("clears the timeout when the response body is cancelled", async () => {
    let cancel = jest.fn();
    let { response } = await handle({
      generateResponse: () => new Response(new ReadableStream({ cancel })),
    });
    await response.body!.cancel("No longer needed");
    await streamCleanup();
    expect(cancel).toHaveBeenCalledWith("No longer needed");
    expect(jest.getTimerCount()).toBe(0);
  });

  test("clears the timeout when the response has no body", async () => {
    await handle({ generateResponse: () => new Response(null) });
    expect(jest.getTimerCount()).toBe(0);
  });

  test("clears the timeout when generateResponse throws", async () => {
    await expect(
      handle({
        generateResponse() {
          throw new Error("Encoding failed");
        },
      }),
    ).rejects.toThrow("Encoding failed");
    expect(jest.getTimerCount()).toBe(0);
  });

  test("throws when the response body is locked", async () => {
    await expect(
      handle({
        generateResponse() {
          let response = new Response("Encoded Flight");
          response.body!.getReader();
          return response;
        },
      }),
    ).rejects.toThrow("generateResponse returned a used response body");
    expect(jest.getTimerCount()).toBe(0);
  });

  test("throws when the response body was already read", async () => {
    let response = new Response("Encoded Flight");
    // `text()` leaves the body locked, so read it and release the lock instead
    let reader = response.body!.getReader();
    await reader.read();
    reader.releaseLock();
    await expect(handle({ generateResponse: () => response })).rejects.toThrow(
      "generateResponse returned a used response body",
    );
    expect(jest.getTimerCount()).toBe(0);
  });

  test("aborts the render signal right away when the request already aborted", async () => {
    // An aborted request doesn't reach the render, but it still gets a manifest
    let { options } = await handle({
      request: new Request("https://remix.run/.manifest?paths=/", {
        signal: AbortSignal.abort(),
      }),
    });
    expect(options.signal.aborted).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });
});
