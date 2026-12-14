import http from "node:http";
import type { AddressInfo } from "node:net";

let createRequestListener: typeof import("../server").createRequestListener;

// We don't want to test that the React Router server works here (that's what
// the playwright tests do), we just want to test the node adapter
let mockedCreateRequestHandler = jest.fn() as jest.MockedFunction<
  typeof import("react-router").createRequestHandler
>;

(jest as any).unstable_mockModule("react-router", () => ({
  createRequestHandler: mockedCreateRequestHandler,
}));

beforeAll(async () => {
  ({ createRequestListener } = await import("../server"));
});

// Send the request path and headers as-is, without client-side URL
// normalization
function send(options: http.RequestOptions) {
  return new Promise<{ status?: number; text: string }>((resolve, reject) => {
    let req = http.request({ agent: false, ...options }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({ status: res.statusCode, text }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("node createRequestListener", () => {
  it("handles requests and responds with a 400 for requests that cannot be converted to a Request", async () => {
    let handler = jest.fn(
      async (req: Request) => new Response(`URL: ${new URL(req.url).pathname}`),
    );
    mockedCreateRequestHandler.mockImplementation(() => handler);
    let getLoadContext = jest.fn();
    let consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});

    let server = http.createServer(
      // We don't have a real app to test, but it doesn't matter. We won't ever
      // call through to the real createRequestHandler
      // @ts-expect-error
      createRequestListener({ build: {}, getLoadContext }),
    );
    await new Promise<void>((resolve) => server.listen(0, resolve));
    let { port } = server.address() as AddressInfo;

    try {
      let res = await send({ port, path: "/foo/bar" });
      expect(res.status).toBe(200);
      expect(res.text).toBe("URL: /foo/bar");
      expect(handler).toHaveBeenCalledTimes(1);
      expect(getLoadContext).toHaveBeenCalledWith(
        handler.mock.calls[0][0],
        expect.objectContaining({
          address: expect.any(String),
          port: expect.any(Number),
        }),
      );

      for (let options of [
        { path: "/foo\\bar" },
        { path: "/foo/bar", headers: { Host: "example.com/baz" } },
      ]) {
        res = await send({ port, ...options });
        expect(res.status).toBe(400);
        expect(res.text).toBe("Bad Request");
        expect(handler).toHaveBeenCalledTimes(1);
      }
    } finally {
      consoleError.mockRestore();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
