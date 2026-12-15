import { Readable } from "node:stream";
import type { AddressInfo } from "node:net";
import http from "node:http";
import { createRequestHandler as createRemixRequestHandler } from "react-router";
import { createReadableStreamFromReadable } from "@react-router/node";
import express from "express";
import { createRequest, createResponse } from "node-mocks-http";
import supertest from "supertest";

import {
  createRemixHeaders,
  createRemixRequest,
  createRequestHandler,
} from "../server";

// We don't want to test that the remix server works here (that's what the
// playwright tests do), we just want to test the express adapter
jest.mock("react-router", () => {
  let original = jest.requireActual("react-router");
  return {
    ...original,
    createRequestHandler: jest.fn(),
  };
});
let mockedCreateRequestHandler =
  createRemixRequestHandler as jest.MockedFunction<
    typeof createRemixRequestHandler
  >;

function createApp() {
  let app = express();

  app.all(
    "*",
    // We don't have a real app to test, but it doesn't matter. We won't ever
    // call through to the real createRequestHandler
    // @ts-expect-error
    createRequestHandler({ build: {} }),
  );

  return app;
}

describe("express createRequestHandler", () => {
  describe("basic requests", () => {
    afterEach(() => {
      mockedCreateRequestHandler.mockReset();
    });

    afterAll(() => {
      jest.restoreAllMocks();
    });

    it("handles requests", async () => {
      mockedCreateRequestHandler.mockImplementation(() => async (req) => {
        return new Response(`URL: ${new URL(req.url).pathname}`);
      });

      let request = supertest(createApp());
      let res = await request.get("/foo/bar");

      expect(res.status).toBe(200);
      expect(res.text).toBe("URL: /foo/bar");
      expect(res.headers["x-powered-by"]).toBe("Express");
    });

    it("handles root // URLs", async () => {
      mockedCreateRequestHandler.mockImplementation(() => async (req) => {
        return new Response("URL: " + new URL(req.url).pathname);
      });

      let request = supertest(createApp());
      let res = await request.get("//");

      expect(res.status).toBe(200);
      expect(res.text).toBe("URL: //");
    });

    it("handles nested // URLs", async () => {
      mockedCreateRequestHandler.mockImplementation(() => async (req) => {
        return new Response("URL: " + new URL(req.url).pathname);
      });

      let request = supertest(createApp());
      let res = await request.get("//foo//bar");

      expect(res.status).toBe(200);
      expect(res.text).toBe("URL: //foo//bar");
    });

    describe("request paths", () => {
      let server: http.Server;
      let handler: jest.Mock;

      // Use `http.request` so the path is sent to the server exactly as written
      function get(path: string): Promise<{ status: number; text: string }> {
        let { port } = server.address() as AddressInfo;
        return new Promise((resolve, reject) => {
          let options = { host: "127.0.0.1", port, path, agent: false };
          let req = http.request(options, (res) => {
            let text = "";
            res.setEncoding("utf8");
            res.on("data", (chunk) => (text += chunk));
            res.on("end", () => resolve({ status: res.statusCode!, text }));
          });
          req.on("error", reject);
          req.end();
        });
      }

      beforeEach(async () => {
        handler = jest.fn(async (req: Request) => {
          let url = new URL(req.url);
          return new Response(`URL: ${url.pathname}${url.search}`);
        });
        mockedCreateRequestHandler.mockImplementation(() => handler);
        await new Promise<void>((resolve) => {
          server = createApp().listen(0, "127.0.0.1", () => resolve());
        });
      });

      afterEach(async () => {
        await new Promise((resolve) => server.close(resolve));
      });

      it.each(["/foo\tbar", "*/foo", "http://other.test/foo"])(
        "rejects the request target %j",
        async (url) => {
          // Current Node versions reject some of these before they reach
          // Express, so call the handler directly
          let req = createRequest({ url, method: "GET" });
          let res = createResponse();
          let next = jest.fn();

          // @ts-expect-error
          await createRequestHandler({ build: {} })(req, res, next);

          expect(res.statusCode).toBe(400);
          expect(handler).not.toHaveBeenCalled();
          expect(next).not.toHaveBeenCalled();
        },
      );

      it("rejects request paths containing a literal backslash", async () => {
        let res = await get("/foo\\..\\bar/baz");

        expect(res.status).toBe(400);
        expect(res.text).toBe("Bad Request");
        expect(handler).not.toHaveBeenCalled();
      });

      it("allows percent-encoded backslashes in the request path", async () => {
        let res = await get("/foo%5C..%5Cbar/baz");

        expect(res.status).toBe(200);
        expect(res.text).toBe("URL: /foo%5C..%5Cbar/baz");
      });

      it("allows backslashes in the query string", async () => {
        let res = await get("/foo/bar?a=b\\c");

        expect(res.status).toBe(200);
        expect(res.text).toBe("URL: /foo/bar?a=b\\c");
      });
    });

    it("handles null body", async () => {
      mockedCreateRequestHandler.mockImplementation(() => async () => {
        return new Response(null, { status: 200 });
      });

      let request = supertest(createApp());
      let res = await request.get("/");

      expect(res.status).toBe(200);
    });

    // https://github.com/node-fetch/node-fetch/blob/4ae35388b078bddda238277142bf091898ce6fda/test/response.js#L142-L148
    it("handles body as stream", async () => {
      mockedCreateRequestHandler.mockImplementation(() => async () => {
        let readable = Readable.from("hello world");
        let stream = createReadableStreamFromReadable(readable);
        return new Response(stream, { status: 200 });
      });

      let request = supertest(createApp());
      let res = await request.get("/");
      expect(res.status).toBe(200);
      expect(res.text).toBe("hello world");
    });

    it("handles status codes", async () => {
      mockedCreateRequestHandler.mockImplementation(() => async () => {
        return new Response(null, { status: 204 });
      });

      let request = supertest(createApp());
      let res = await request.get("/");

      expect(res.status).toBe(204);
    });

    it("sets headers", async () => {
      mockedCreateRequestHandler.mockImplementation(() => async () => {
        let headers = new Headers({ "X-Time-Of-Year": "most wonderful" });
        headers.append(
          "Set-Cookie",
          "first=one; Expires=0; Path=/; HttpOnly; Secure; SameSite=Lax",
        );
        headers.append(
          "Set-Cookie",
          "second=two; MaxAge=1209600; Path=/; HttpOnly; Secure; SameSite=Lax",
        );
        headers.append(
          "Set-Cookie",
          "third=three; Expires=Wed, 21 Oct 2015 07:28:00 GMT; Path=/; HttpOnly; Secure; SameSite=Lax",
        );
        return new Response(null, { headers });
      });

      let request = supertest(createApp());
      let res = await request.get("/");

      expect(res.headers["x-time-of-year"]).toBe("most wonderful");
      expect(res.headers["set-cookie"]).toEqual([
        "first=one; Expires=0; Path=/; HttpOnly; Secure; SameSite=Lax",
        "second=two; MaxAge=1209600; Path=/; HttpOnly; Secure; SameSite=Lax",
        "third=three; Expires=Wed, 21 Oct 2015 07:28:00 GMT; Path=/; HttpOnly; Secure; SameSite=Lax",
      ]);
    });

    it("ignores response writes after the client disconnects", async () => {
      let server: http.Server | undefined;
      let errors: unknown[] = [];
      let closeServerTimeout: ReturnType<typeof setTimeout> | undefined;
      let handlerStarted!: () => void;
      let handlerStartedPromise = new Promise<void>((resolve) => {
        handlerStarted = resolve;
      });

      mockedCreateRequestHandler.mockImplementation(() => async (req) => {
        handlerStarted();

        await new Promise<void>((resolve) => {
          req.signal.addEventListener("abort", () => resolve(), {
            once: true,
          });
        });

        let readable = Readable.from("hello world");
        let stream = createReadableStreamFromReadable(readable);
        closeServerTimeout = setTimeout(() => server?.close(), 25);
        return new Response(stream, { status: 200 });
      });

      let app = createApp();
      app.use(
        (
          error: unknown,
          _req: express.Request,
          _res: express.Response,
          _next: express.NextFunction,
        ) => {
          errors.push(error);
          server?.close();
        },
      );

      await new Promise<void>((resolve) => {
        server = app.listen(0, "127.0.0.1", () => resolve());
      });

      let { port } = server.address() as AddressInfo;
      let request = http.get({
        host: "127.0.0.1",
        port,
        path: "/",
      });

      request.on("error", () => {});
      await handlerStartedPromise;
      request.destroy();

      await new Promise<void>((resolve, reject) => {
        server!.on("close", () => resolve());
        setTimeout(
          () => reject(new Error("Timed out waiting for server to close")),
          1000,
        );
      });

      clearTimeout(closeServerTimeout);
      expect(errors).toEqual([]);
    });
  });
});

describe("express createRemixHeaders", () => {
  describe("creates fetch headers from express headers", () => {
    it("handles empty headers", () => {
      let headers = createRemixHeaders({});
      expect(Object.fromEntries(headers.entries())).toMatchInlineSnapshot(`{}`);
    });

    it("handles simple headers", () => {
      let headers = createRemixHeaders({ "x-foo": "bar" });
      expect(headers.get("x-foo")).toBe("bar");
    });

    it("handles multiple headers", () => {
      let headers = createRemixHeaders({ "x-foo": "bar", "x-bar": "baz" });
      expect(headers.get("x-foo")).toBe("bar");
      expect(headers.get("x-bar")).toBe("baz");
    });

    it("handles headers with multiple values", () => {
      let headers = createRemixHeaders({
        "x-foo": ["bar", "baz"],
        "x-bar": "baz",
      });
      expect(headers.get("x-foo")).toEqual("bar, baz");
      expect(headers.get("x-bar")).toBe("baz");
    });

    it("handles multiple set-cookie headers", () => {
      let headers = createRemixHeaders({
        "set-cookie": [
          "__session=some_value; Path=/; Secure; HttpOnly; MaxAge=7200; SameSite=Lax",
          "__other=some_other_value; Path=/; Secure; HttpOnly; Expires=Wed, 21 Oct 2015 07:28:00 GMT; SameSite=Lax",
        ],
      });
      expect(headers.getSetCookie()).toEqual([
        "__session=some_value; Path=/; Secure; HttpOnly; MaxAge=7200; SameSite=Lax",
        "__other=some_other_value; Path=/; Secure; HttpOnly; Expires=Wed, 21 Oct 2015 07:28:00 GMT; SameSite=Lax",
      ]);
    });
  });
});

describe("express createRemixRequest", () => {
  it("creates a request with the correct headers", async () => {
    let expressRequest = createRequest({
      url: "/foo/bar",
      method: "GET",
      protocol: "http",
      hostname: "localhost",
      headers: {
        "Cache-Control": "max-age=300, s-maxage=3600",
        Host: "localhost:3000",
      },
    });
    let expressResponse = createResponse();

    let remixRequest = createRemixRequest(expressRequest, expressResponse);

    expect(remixRequest.method).toBe("GET");
    expect(remixRequest.headers.get("cache-control")).toBe(
      "max-age=300, s-maxage=3600",
    );
    expect(remixRequest.headers.get("host")).toBe("localhost:3000");
  });

  it("validates parsed port", async () => {
    let expressRequest = createRequest({
      url: "/foo/bar",
      method: "GET",
      protocol: "http",
      hostname: "localhost",
      headers: {
        "Cache-Control": "max-age=300, s-maxage=3600",
        Host: "localhost:3000",
        "x-forwarded-host": ":/spoofed",
      },
    });
    let expressResponse = createResponse();

    let remixRequest = createRemixRequest(expressRequest, expressResponse);

    expect(remixRequest.method).toBe("GET");
    expect(remixRequest.headers.get("cache-control")).toBe(
      "max-age=300, s-maxage=3600",
    );
    expect(remixRequest.headers.get("host")).toBe("localhost:3000");
    expect(remixRequest.url).toBe("http://localhost:3000/foo/bar");
  });

  it("does not use x-forwarded-host port unless trust proxy is enabled", async () => {
    let expressRequest = createRequest({
      url: "/foo/bar",
      method: "GET",
      protocol: "http",
      hostname: "localhost",
      headers: {
        Host: "localhost:3000",
        "x-forwarded-host": "example.com:8443",
      },
    });
    let expressResponse = createResponse();

    let remixRequest = createRemixRequest(expressRequest, expressResponse);

    expect(remixRequest.url).toBe("http://localhost:3000/foo/bar");
  });

  it("uses x-forwarded-host port when trust proxy is enabled", async () => {
    let app = express();
    app.set("trust proxy", true);
    let expressRequest = createRequest({
      app,
      url: "/foo/bar",
      method: "GET",
      protocol: "http",
      hostname: "example.com",
      headers: {
        Host: "localhost:3000",
        "x-forwarded-host": "example.com:8443",
      },
    });
    let expressResponse = createResponse();

    let remixRequest = createRemixRequest(expressRequest, expressResponse);

    expect(remixRequest.url).toBe("http://example.com:8443/foo/bar");
  });

  it("ignores invalid characters in host values", async () => {
    let expressRequest = createRequest({
      url: "/foo/bar",
      method: "GET",
      protocol: "http",
      hostname: "localhost/invalid",
      headers: {
        Host: "localhost:3000",
      },
    });
    let expressResponse = createResponse();

    let remixRequest = createRemixRequest(expressRequest, expressResponse);

    expect(remixRequest.url).toBe("http://localhost:3000/foo/bar");
  });

  it("falls back for invalid host values", async () => {
    let expressRequest = createRequest({
      url: "/foo/bar",
      method: "GET",
      protocol: "http",
      hostname: "/invalid",
      headers: {
        Host: "localhost:3000",
      },
    });
    let expressResponse = createResponse();

    let remixRequest = createRemixRequest(expressRequest, expressResponse);

    expect(remixRequest.url).toBe("http://localhost:3000/foo/bar");
  });

  it("ignores a forwarded protocol that is not http or https", async () => {
    let app = express();
    app.set("trust proxy", true);
    app.use((req, res) => {
      res.send(createRemixRequest(req, res).url);
    });

    let response = await supertest(app)
      .get("/pricing")
      .set("Host", "localhost:3000")
      .set("X-Forwarded-Proto", "https://x/other/path?");

    expect(response.text).toBe("http://localhost:3000/pricing");
  });

  it.each([
    ["http", "http://localhost:3000/pricing"],
    ["https", "https://localhost:3000/pricing"],
    ["HTTPS", "https://localhost:3000/pricing"],
    ["https, http", "https://localhost:3000/pricing"],
    ["bogus, https", "http://localhost:3000/pricing"],
  ])(
    "uses the first forwarded protocol only when it is http or https (%s)",
    async (forwardedProto, url) => {
      let app = express();
      app.set("trust proxy", true);
      app.use((req, res) => {
        res.send(createRemixRequest(req, res).url);
      });

      let response = await supertest(app)
        .get("/pricing")
        .set("Host", "localhost:3000")
        .set("X-Forwarded-Proto", forwardedProto);

      expect(response.text).toBe(url);
    },
  );

  it.each([
    [" https ", "https"],
    ["HTTP:", "http"],
    [" Https: ", "https"],
  ])("normalizes the protocol %j to %s", (protocol, expected) => {
    let expressRequest = createRequest({
      url: "/pricing",
      method: "GET",
      protocol,
      hostname: "localhost",
      headers: {
        Host: "localhost:3000",
      },
    });
    let expressResponse = createResponse();

    let remixRequest = createRemixRequest(expressRequest, expressResponse);

    expect(remixRequest.url).toBe(`${expected}://localhost:3000/pricing`);
  });

  it.each(["https", "https://x/other/path?"])(
    "does not use the forwarded protocol %s without trust proxy",
    async (forwardedProto) => {
      let app = express();
      app.use((req, res) => {
        res.send(createRemixRequest(req, res).url);
      });

      let response = await supertest(app)
        .get("/pricing")
        .set("Host", "localhost:3000")
        .set("X-Forwarded-Proto", forwardedProto);

      expect(response.text).toBe("http://localhost:3000/pricing");
    },
  );

  it("falls back to the encrypted connection protocol", () => {
    let expressRequest = createRequest({
      url: "/pricing",
      method: "GET",
      protocol: "https://x/other/path?",
      hostname: "localhost",
      headers: {
        Host: "localhost:3000",
      },
    });
    expressRequest.socket = { encrypted: true } as any;
    let expressResponse = createResponse();

    let remixRequest = createRemixRequest(expressRequest, expressResponse);

    expect(remixRequest.url).toBe("https://localhost:3000/pricing");
  });
});
