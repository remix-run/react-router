import http from "node:http";
import http2 from "node:http2";
import net, { type AddressInfo } from "node:net";
import { createRequestHandler as createReactRouterRequestHandler } from "react-router";

import { createRequestListener } from "../server";
import { createRequest } from "../vendor/node-fetch-server/request-listener";

// We don't want to test that the React Router server works here, we just want
// to test the node adapter
jest.mock("react-router", () => {
  let original = jest.requireActual("react-router");
  return {
    ...original,
    createRequestHandler: jest.fn(),
  };
});
let mockedCreateRequestHandler =
  createReactRouterRequestHandler as jest.MockedFunction<
    typeof createReactRouterRequestHandler
  >;

type TestResponse = { status: number; statusText?: string; text: string };

function createListener() {
  // We don't have a real app to test, but it doesn't matter. We won't ever
  // call through to the real createRequestHandler
  // @ts-expect-error
  return createRequestListener({ build: {} });
}

describe("node createRequestListener", () => {
  let server: http.Server;
  let handler: jest.Mock<Promise<Response>, [Request]>;
  let consoleError: jest.SpyInstance;

  // Use `http.request` so the request is sent to the server exactly as written
  function send(
    path: string,
    init: { method?: string; headers?: http.OutgoingHttpHeaders } = {},
    body?: string,
  ): Promise<TestResponse> {
    let { port } = server.address() as AddressInfo;
    return new Promise((resolve, reject) => {
      let options = { host: "127.0.0.1", port, path, agent: false, ...init };
      let req = http.request(options, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode!,
            statusText: res.statusMessage!,
            text,
          }),
        );
      });
      req.on("error", reject);
      req.end(body);
    });
  }

  // Write the request line to a socket for request targets that `http.request`
  // refuses to send
  function sendRaw(target: string): Promise<number> {
    let { port } = server.address() as AddressInfo;
    return new Promise((resolve, reject) => {
      let data = "";
      let socket = net.connect(port, "127.0.0.1", () => {
        socket.write(
          `GET ${target} HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n`,
        );
      });
      socket.setEncoding("utf8");
      socket.on("data", (chunk) => (data += chunk));
      socket.on("error", reject);
      socket.on("close", () => resolve(Number(data.split(" ")[1])));
    });
  }

  beforeEach(async () => {
    // Rejected requests are logged
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    handler = jest.fn(async (req: Request) => {
      let url = new URL(req.url);
      return new Response(`URL: ${url.pathname}${url.search}`);
    });
    mockedCreateRequestHandler.mockImplementation(() => handler);

    server = http.createServer(createListener());
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
  });

  afterEach(async () => {
    consoleError.mockRestore();
    mockedCreateRequestHandler.mockReset();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it("handles requests", async () => {
    let res = await send("/foo/bar?a=b");

    expect(res.status).toBe(200);
    expect(res.statusText).toBe("OK");
    expect(res.text).toBe("URL: /foo/bar?a=b");
  });

  it("sends the status text of the response", async () => {
    handler.mockImplementation(
      async () => new Response("done", { status: 201, statusText: "Custom" }),
    );

    let res = await send("/foo");

    expect(res.status).toBe(201);
    expect(res.statusText).toBe("Custom");
  });

  describe("request paths", () => {
    it.each([
      ["a tab", "/foo\tbar"],
      ["a trailing tab", "/foo\t"],
      ["a trailing form feed", "/foo\f"],
    ])("rejects request paths containing %s", (_, target) => {
      // Current Node versions reject these paths before they reach the
      // listener, so create the request directly
      let req = { url: target } as http.IncomingMessage;
      let res = {} as http.ServerResponse;

      expect(() => createRequest(req, res)).toThrow(
        "Invalid request target: control character in path",
      );
    });

    it("rejects request paths containing a literal backslash", async () => {
      let res = await send("/foo\\..\\bar/baz");

      expect(res.status).toBe(400);
      expect(res.text).toBe("Bad Request");
      expect(handler).not.toHaveBeenCalled();
    });

    it("allows percent-encoded backslashes in the request path", async () => {
      let res = await send("/foo%5C..%5Cbar/baz");

      expect(res.status).toBe(200);
      expect(res.text).toBe("URL: /foo%5C..%5Cbar/baz");
    });

    it("allows backslashes in the query string", async () => {
      let res = await send("/foo/bar?a=b\\c");

      expect(res.status).toBe(200);
      expect(res.text).toBe("URL: /foo/bar?a=b\\c");
    });

    it("treats a request target starting with // as a path", async () => {
      handler.mockImplementation(async (req) => new Response(req.url));

      let res = await send("//other.test/foo", {
        headers: { Host: "example.com" },
      });

      expect(res.status).toBe(200);
      expect(res.text).toBe("http://example.com//other.test/foo");
    });

    it.each([
      ["http://other.test/foo?a=b", "example.com", "http://other.test/foo?a=b"],
      [
        "http://other.test:8080/foo",
        "example.com:3000",
        "http://other.test:8080/foo",
      ],
      ["HTTP://other.test", "example.com", "http://other.test/"],
      ["http://other.test?a=b", "example.com", "http://other.test/?a=b"],
      // The protocol comes from the connection, not the request target
      ["https://other.test/foo", "example.com", "http://other.test/foo"],
    ])(
      "handles the absolute request target %s",
      async (target, host, expected) => {
        handler.mockImplementation(async (req) => new Response(req.url));

        let res = await send(target, { headers: { Host: host } });

        expect(res.status).toBe(200);
        expect(res.text).toBe(expected);
      },
    );

    it.each(["http://foo@other.test/foo", "http:///foo"])(
      "rejects the absolute request target %s",
      async (target) => {
        let status = await sendRaw(target);

        expect(status).toBe(400);
        expect(handler).not.toHaveBeenCalled();
      },
    );

    it.each(["ws://other.test/foo", "x://other.test/foo", "*/foo", "*foo"])(
      "rejects the request target %s",
      async (target) => {
        let status = await sendRaw(target);

        expect(status).toBe(400);
        expect(handler).not.toHaveBeenCalled();
      },
    );

    it("handles the asterisk request target", async () => {
      handler.mockImplementation(async (req) => new Response(req.url));

      let res = await send("*", {
        method: "OPTIONS",
        headers: { Host: "example.com" },
      });

      expect(res.status).toBe(200);
      expect(res.text).toBe("http://example.com/*");
    });
  });

  describe("request hosts", () => {
    it.each([
      "example.com",
      "example.com:3000",
      "127.0.0.1:3000",
      "[::1]:3000",
      "my_host.internal:3000",
      "xn--bcher-kva.example",
    ])("accepts the host %s", async (host) => {
      handler.mockImplementation(async (req) => new Response(req.url));

      let res = await send("/foo", { headers: { Host: host } });

      expect(res.status).toBe(200);
      expect(res.text).toBe(`http://${host}/foo`);
    });

    it.each([
      "example.com/foo",
      "example.com\\foo",
      "example.com?foo",
      "example.com#foo",
      "foo@example.com",
      "example .com",
    ])("rejects the host %s", async (host) => {
      let res = await send("/foo", { headers: { Host: host } });

      expect(res.status).toBe(400);
      expect(res.text).toBe("Bad Request");
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe("request bodies", () => {
    it("has no body for a request without one", async () => {
      handler.mockImplementation(
        async (req) => new Response(String(req.body === null)),
      );

      let res = await send("/foo", { method: "POST" });

      expect(res.text).toBe("true");
    });

    it("reads the request body", async () => {
      handler.mockImplementation(async (req) => new Response(await req.text()));

      let res = await send("/foo", { method: "POST" }, "hello");

      expect(res.text).toBe("hello");
    });
  });

  describe("request signal", () => {
    it("is not aborted when the response completes", async () => {
      let request!: Request;
      handler.mockImplementation(async (req) => {
        request = req;
        return new Response("done");
      });

      let res = await send("/foo");
      // Give the server time to observe the closed connection
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(res.text).toBe("done");
      expect(request.signal.aborted).toBe(false);
    });

    it("is aborted when the client disconnects before the response", async () => {
      let handlerStarted!: () => void;
      let handlerStartedPromise = new Promise<void>((resolve) => {
        handlerStarted = resolve;
      });
      let aborted!: () => void;
      let abortedPromise = new Promise<void>((resolve) => {
        aborted = resolve;
      });
      handler.mockImplementation(async (req) => {
        req.signal.addEventListener("abort", () => aborted(), { once: true });
        handlerStarted();
        await abortedPromise;
        return new Response("done");
      });

      let { port } = server.address() as AddressInfo;
      let req = http.get({ host: "127.0.0.1", port, path: "/", agent: false });
      req.on("error", () => {});
      await handlerStartedPromise;
      req.destroy();

      await expect(abortedPromise).resolves.toBeUndefined();
    });
  });

  it("cancels a streaming response body when the client disconnects", async () => {
    let cancelled!: () => void;
    let cancelledPromise = new Promise<void>((resolve) => {
      cancelled = resolve;
    });
    handler.mockImplementation(async () => {
      let stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("first chunk"));
        },
        cancel() {
          cancelled();
        },
      });
      return new Response(stream);
    });

    let { port } = server.address() as AddressInfo;
    let req = http.get(
      { host: "127.0.0.1", port, path: "/", agent: false },
      (res) => {
        res.once("data", () => req.destroy());
      },
    );
    req.on("error", () => {});

    await expect(cancelledPromise).resolves.toBeUndefined();
  });

  describe("HTTP/2", () => {
    let h2Server: http2.Http2Server;

    function sendH2(headers: http2.OutgoingHttpHeaders): Promise<TestResponse> {
      let { port } = h2Server.address() as AddressInfo;
      return new Promise((resolve, reject) => {
        let session = http2.connect(`http://127.0.0.1:${port}`);
        session.on("error", reject);
        let stream = session.request({ ":path": "/foo", ...headers });
        let status = 0;
        let text = "";
        stream.setEncoding("utf8");
        stream.on("response", (h) => (status = Number(h[":status"])));
        stream.on("data", (chunk) => (text += chunk));
        stream.on("error", reject);
        stream.on("close", () => {
          session.close();
          resolve({ status, text });
        });
        stream.end();
      });
    }

    beforeEach(async () => {
      h2Server = http2.createServer();
      h2Server.on("request", createListener() as any);
      await new Promise<void>((resolve) => {
        h2Server.listen(0, "127.0.0.1", () => resolve());
      });
    });

    afterEach(async () => {
      await new Promise((resolve) => h2Server.close(resolve));
    });

    it("handles requests", async () => {
      handler.mockImplementation(async (req) => new Response(req.url));

      let res = await sendH2({ ":authority": "example.com" });

      expect(res.status).toBe(200);
      expect(res.text).toBe("http://example.com/foo");
    });

    it("omits connection-specific response headers", async () => {
      handler.mockImplementation(
        async () =>
          new Response("done", {
            headers: { Connection: "keep-alive", "Keep-Alive": "timeout=5" },
          }),
      );

      let res = await sendH2({ ":authority": "example.com" });

      expect(res.status).toBe(200);
      expect(res.text).toBe("done");
    });

    it("rejects a host header that does not match the authority", async () => {
      let res = await sendH2({
        ":authority": "example.com",
        host: "other.test",
      });

      expect(res.status).toBe(400);
      expect(res.text).toBe("Bad Request");
      expect(handler).not.toHaveBeenCalled();
    });
  });
});
