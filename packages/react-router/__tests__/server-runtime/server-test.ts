/**
 * @jest-environment node
 */

import { setImmediate } from "node:timers/promises";

import {
  createContext,
  RouterContextProvider,
  type StaticHandlerContext,
} from "react-router";

import { createRequestHandler } from "../../lib/server-runtime/server";
import { ServerMode } from "../../lib/server-runtime/mode";
import { URL_LIMIT } from "../../lib/dom/ssr/fog-of-war";
import { mockServerBuild } from "./utils";
import { Deferred } from "../../vendor/turbo-stream-v2/utils";

function spyConsole() {
  // https://github.com/facebook/react/issues/7047
  let spy: any = {};

  beforeAll(() => {
    spy.console = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterAll(() => {
    spy.console.mockRestore();
  });

  return spy;
}

describe("API-only build-time document requests", () => {
  it.each([
    [false, {}, 404],
    [false, { "X-React-Router-Prerender": "yes" }, 404],
    [false, { "X-React-Router-SPA-Mode": "yes" }, 404],
    [true, {}, 404],
    [true, { "X-React-Router-Prerender": "no" }, 404],
    [true, { "X-React-Router-Prerender-Data": "data" }, 404],
    [true, { "X-React-Router-Prerender": "yes" }, 200],
    [true, { "X-React-Router-SPA-Mode": "yes" }, 200],
  ] as const)(
    "with build-time environment=%s and headers=%j returns %s",
    async (isBuildTime, headers, status) => {
      let previous = process.env.IS_RR_BUILD_REQUEST;
      try {
        if (isBuildTime) {
          process.env.IS_RR_BUILD_REQUEST = "yes";
        } else {
          delete process.env.IS_RR_BUILD_REQUEST;
        }
        let build = {
          ...mockServerBuild({ root: { path: "", default: {} } }),
          ssr: true,
          unstable_apiOnly: true,
          prerender: ["/"],
        };
        let response = await createRequestHandler(
          build,
          ServerMode.Production,
        )(new Request("http://localhost/", { headers }));
        expect(response.status).toBe(status);
      } finally {
        if (previous === undefined) {
          delete process.env.IS_RR_BUILD_REQUEST;
        } else {
          process.env.IS_RR_BUILD_REQUEST = previous;
        }
      }
    },
  );

  it.each([[[]], [["/"]]])(
    "serves data requests with a malformed percent-encoding (prerender: %j)",
    async (prerender: string[]) => {
      let build = {
        ...mockServerBuild({
          root: { path: "", default: {} },
          item: {
            parentId: "root",
            path: ":id",
            default: {},
            loader: ({ params }) => params.id,
          },
        }),
        ssr: true,
        unstable_apiOnly: true,
        prerender,
      };
      let response = await createRequestHandler(
        build,
        ServerMode.Production,
      )(new Request("http://localhost/%E0%A4%A.data"));
      expect(response.status).toBe(200);
      expect(await response.text()).toContain('"%E0%A4%A"');
    },
  );
});

describe("server", () => {
  let routeId = "root";
  let build = mockServerBuild(
    {
      [routeId]: {
        path: "",
        action: ({ request }) =>
          new Response(`${request.method} ${request.url} ACTION`),
        loader: ({ request }) =>
          new Response(`${request.method} ${request.url} LOADER`),
        default: () => "COMPONENT",
      },
    },
    {
      handleDocumentRequest(request) {
        return new Response(`${request.method}, ${request.url} COMPONENT`);
      },
    },
  );

  describe("createRequestHandler", () => {
    let spy = spyConsole();

    beforeEach(() => {
      spy.console.mockClear();
    });

    let allowThrough = [
      ["GET", "/", "COMPONENT"],
      ["GET", "/_.data", "LOADER"],
      ["POST", "/", "COMPONENT"],
      ["POST", "/_.data", "ACTION"],
      ["PUT", "/", "COMPONENT"],
      ["PUT", "/_.data", "ACTION"],
      ["DELETE", "/", "COMPONENT"],
      ["DELETE", "/_.data", "ACTION"],
      ["PATCH", "/", "COMPONENT"],
      ["PATCH", "/_.data", "ACTION"],
    ];
    it.each(allowThrough)(
      `allows through %s request to %s`,
      async (method, to, expected) => {
        let handler = createRequestHandler(build);
        let response = await handler(
          new Request(`http://localhost:3000${to}`, {
            method,
          }),
        );

        expect(response.status).toBe(200);
        let text = await response.text();
        expect(text).toContain(method);
        expect(text).toContain(expected);
        expect(spy.console).not.toHaveBeenCalled();
      },
    );

    it("strips body for HEAD requests", async () => {
      let handler = createRequestHandler(build);
      let response = await handler(
        new Request("http://localhost:3000/", {
          method: "HEAD",
        }),
      );

      expect(await response.text()).toBe("");
    });

    it("cancels the discarded body for HEAD requests", async () => {
      let cancel = jest.fn();
      let build = mockServerBuild({
        root: {
          path: "/",
          loader: () =>
            new Response(
              new ReadableStream({
                pull(controller) {
                  controller.enqueue(new TextEncoder().encode("chunk"));
                },
                cancel,
              }),
              { headers: { "Content-Type": "application/octet-stream" } },
            ),
        },
      });
      let handler = createRequestHandler(build);
      let response = await handler(
        new Request("http://localhost:3000/", {
          method: "HEAD",
        }),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe(
        "application/octet-stream",
      );
      expect(response.body).toBeNull();
      expect(cancel).toHaveBeenCalledTimes(1);
    });

    it("handles nested deferred rejections after a HEAD data response", async () => {
      let outer = new Deferred();
      let inner = new Deferred();
      let build = mockServerBuild({
        root: {
          path: "/",
          default: () => null,
          loader: () => ({ outer: outer.promise }),
        },
      });
      let response = await createRequestHandler(build)(
        new Request("http://localhost:3000/_.data", { method: "HEAD" }),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("text/x-script");
      expect(response.body).toBeNull();

      outer.resolve({ inner: inner.promise });
      await setImmediate();
      inner.reject(new Error("Nested deferred rejection"));
      await setImmediate();

      expect(spy.console).not.toHaveBeenCalled();
    });

    it("reflects trailing slash in static handler locations", async () => {
      let build = mockServerBuild(
        {
          root: {
            path: "",
            default: {},
          },
          "routes/random": {
            parentId: "root",
            path: "random",
            default: {},
          },
        },
        {
          handleDocumentRequest(_request, _status, _headers, context) {
            return Response.json({
              pathname: context.staticHandlerContext.location.pathname,
            });
          },
        },
      );

      let handler = createRequestHandler(build);
      let response = await handler(new Request("http://localhost:3000/random"));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ pathname: "/random" });

      response = await handler(new Request("http://localhost:3000/random/"));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ pathname: "/random/" });
    });

    it("accepts proper values from getLoadContext", async () => {
      let fooContext = createContext<string>();
      let build = mockServerBuild(
        {
          root: {
            path: "",
            loader: ({ context }) => context.get(fooContext),
            default: () => "COMPONENT",
          },
        },
        {
          handleDocumentRequest(request) {
            return new Response(`${request.method}, ${request.url} COMPONENT`);
          },
        },
      );
      let handler = createRequestHandler(build);
      let response = await handler(
        new Request("http://localhost:3000/_.data"),
        new RouterContextProvider(new Map([[fooContext, "FOO"]])),
      );

      expect(await response.text()).toContain("FOO");
    });

    it("errors if an invalid value is returned from getLoadContext", async () => {
      let handleErrorSpy = jest.fn();
      let build = mockServerBuild(
        {
          root: {
            path: "",
            loader: ({ context }) => context.foo,
            default: () => "COMPONENT",
          },
        },
        {
          handleError: handleErrorSpy,
          handleDocumentRequest(request) {
            return new Response(`${request.method}, ${request.url} COMPONENT`);
          },
        },
      );
      let handler = createRequestHandler(build);
      let response = await handler(
        new Request("http://localhost:3000/_.data"),
        {
          foo: "FOO",
        },
      );

      expect(response.status).toBe(500);
      expect(await response.text()).toContain("Unexpected Server Error");
      expect(handleErrorSpy).toHaveBeenCalledTimes(1);
      expect(handleErrorSpy.mock.calls[0][0].message).toBe(
        "Invalid `context` value provided to `handleRequest`. You must " +
          "return an instance of `RouterContextProvider` from your " +
          "`getLoadContext` function.",
      );
      handleErrorSpy.mockRestore();
    });
  });
});

describe("shared server runtime", () => {
  let spy = spyConsole();

  beforeEach(() => {
    spy.console.mockClear();
  });

  let baseUrl = "http://test.com";

  describe("resource routes", () => {
    test("calls resource route loader", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let resourceLoader = jest.fn(() => {
        return Response.json("resource");
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/resource": {
          loader: resourceLoader,
          path: "resource",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/resource`, {
        method: "get",
      });

      let result = await handler(request);
      expect(result.status).toBe(200);
      expect(await result.json()).toBe("resource");
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(resourceLoader.mock.calls.length).toBe(1);
    });

    test("calls sub resource route loader", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let resourceLoader = jest.fn(() => {
        return Response.json("resource");
      });
      let subResourceLoader = jest.fn(() => {
        return Response.json("sub");
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/resource": {
          loader: resourceLoader,
          path: "resource",
        },
        "routes/resource.sub": {
          loader: subResourceLoader,
          path: "resource/sub",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/resource/sub`, {
        method: "get",
      });

      let result = await handler(request);
      expect(result.status).toBe(200);
      expect(await result.json()).toBe("sub");
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(resourceLoader.mock.calls.length).toBe(0);
      expect(subResourceLoader.mock.calls.length).toBe(1);
    });

    test("resource route loader allows thrown responses", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let resourceLoader = jest.fn(() => {
        throw new Response("resource");
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/resource": {
          loader: resourceLoader,
          path: "resource",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/resource`, {
        method: "get",
      });

      let result = await handler(request);
      expect(result.status).toBe(200);
      expect(await result.text()).toBe("resource");
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(resourceLoader.mock.calls.length).toBe(1);
    });

    test("resource route loader responds with generic error when thrown", async () => {
      let error = new Error("should be logged when resource loader throws");
      let loader = jest.fn(() => {
        throw error;
      });
      let build = mockServerBuild({
        "routes/resource": {
          loader,
          path: "resource",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/resource`, {
        method: "get",
      });

      let result = await handler(request);
      expect(await result.text()).toBe(
        "Unexpected Server Error\n\nError: should be logged when resource loader throws",
      );
    });

    test("resource route loader responds with detailed error when thrown in development", async () => {
      let error = new Error("should be logged when resource loader throws");
      let loader = jest.fn(() => {
        throw error;
      });
      let build = mockServerBuild({
        "routes/resource": {
          loader,
          path: "resource",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Development);

      let request = new Request(`${baseUrl}/resource`, {
        method: "get",
      });

      let result = await handler(request);
      expect((await result.text()).includes(error.message)).toBe(true);
      expect(spy.console.mock.calls.length).toBe(1);
    });

    test("calls resource route action", async () => {
      let rootAction = jest.fn(() => {
        return "root";
      });
      let resourceAction = jest.fn(() => {
        return Response.json("resource");
      });
      let build = mockServerBuild({
        root: {
          default: {},
          action: rootAction,
        },
        "routes/resource": {
          action: resourceAction,
          path: "resource",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/resource`, {
        method: "post",
      });

      let result = await handler(request);
      expect(result.status).toBe(200);
      expect(await result.json()).toBe("resource");
      expect(rootAction.mock.calls.length).toBe(0);
      expect(resourceAction.mock.calls.length).toBe(1);
    });

    test("calls sub resource route action", async () => {
      let rootAction = jest.fn(() => {
        return "root";
      });
      let resourceAction = jest.fn(() => {
        return Response.json("resource");
      });
      let subResourceAction = jest.fn(() => {
        return Response.json("sub");
      });
      let build = mockServerBuild({
        root: {
          default: {},
          action: rootAction,
        },
        "routes/resource": {
          action: resourceAction,
          path: "resource",
        },
        "routes/resource.sub": {
          action: subResourceAction,
          path: "resource/sub",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/resource/sub`, {
        method: "post",
      });

      let result = await handler(request);
      expect(result.status).toBe(200);
      expect(await result.json()).toBe("sub");
      expect(rootAction.mock.calls.length).toBe(0);
      expect(resourceAction.mock.calls.length).toBe(0);
      expect(subResourceAction.mock.calls.length).toBe(1);
    });

    test("resource route action allows thrown responses", async () => {
      let rootAction = jest.fn(() => {
        return "root";
      });
      let resourceAction = jest.fn(() => {
        throw new Response("resource");
      });
      let build = mockServerBuild({
        root: {
          default: {},
          action: rootAction,
        },
        "routes/resource": {
          action: resourceAction,
          path: "resource",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/resource`, {
        method: "post",
      });

      let result = await handler(request);
      expect(result.status).toBe(200);
      expect(await result.text()).toBe("resource");
      expect(rootAction.mock.calls.length).toBe(0);
      expect(resourceAction.mock.calls.length).toBe(1);
    });

    test("resource route action responds with generic error when thrown", async () => {
      let error = new Error("should be logged when resource loader throws");
      let action = jest.fn(() => {
        throw error;
      });
      let build = mockServerBuild({
        "routes/resource": {
          action,
          path: "resource",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/resource`, {
        method: "post",
      });

      let result = await handler(request);
      expect(await result.text()).toBe(
        "Unexpected Server Error\n\nError: should be logged when resource loader throws",
      );
    });

    test("resource route action responds with detailed error when thrown in development", async () => {
      let message = "should be logged when resource loader throws";
      let action = jest.fn(() => {
        throw new Error(message);
      });
      let build = mockServerBuild({
        "routes/resource": {
          action,
          path: "resource",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Development);

      let request = new Request(`${baseUrl}/resource`, {
        method: "post",
      });

      let result = await handler(request);
      expect((await result.text()).includes(message)).toBe(true);
      expect(spy.console.mock.calls.length).toBe(1);
    });

    test("aborts request with reason", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let resourceLoader = jest.fn(async () => {
        await new Promise((r) => setTimeout(r, 10));
        return "resource";
      });
      let handleErrorSpy = jest.fn();
      let build = mockServerBuild(
        {
          root: {
            default: {},
            loader: rootLoader,
          },
          "routes/resource": {
            loader: resourceLoader,
            path: "resource",
          },
        },
        {
          handleError: handleErrorSpy,
        },
      );
      let handler = createRequestHandler(build, ServerMode.Test);

      let controller = new AbortController();
      let request = new Request(`${baseUrl}/resource`, {
        method: "get",
        signal: controller.signal,
      });

      let resultPromise = handler(request);
      controller.abort();
      let result = await resultPromise;
      expect(result.status).toBe(500);
      expect(await result.text()).toMatchInlineSnapshot(`
        "Unexpected Server Error

        AbortError: This operation was aborted"
      `);
      expect(handleErrorSpy).toHaveBeenCalledTimes(1);
      expect(handleErrorSpy.mock.calls[0][0] instanceof DOMException).toBe(
        true,
      );
      expect(handleErrorSpy.mock.calls[0][0].name).toBe("AbortError");
      expect(handleErrorSpy.mock.calls[0][0].message).toBe(
        "This operation was aborted",
      );
      expect(handleErrorSpy.mock.calls[0][1].request.method).toBe("GET");
      expect(handleErrorSpy.mock.calls[0][1].request.url).toBe(
        "http://test.com/resource",
      );
    });
  });

  describe.skip("data requests", () => {
    test("data request that does not match loader surfaces 400 error for boundary", async () => {
      let build = mockServerBuild({
        root: {
          default: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/?_data=routes/_index`, {
        method: "get",
      });

      let result = await handler(request);
      expect(result.status).toBe(400);
      expect(headers.has("X-Remix-Response")).toBe(true);
      expect((await result.json()).message).toBeTruthy();
    });

    test("data request that does not match routeId surfaces 403 error for boundary", async () => {
      let build = mockServerBuild({
        root: {
          default: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          loader: () => null,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      // This bug wasn't that the router wasn't returning a 404 (it was), but
      // that we weren't defensive when looking at match.params when we went
      // to call handleDataRequest(), - and that threw it's own uncaught
      // exception triggering a 500.  We need to ensure that this build has a
      // handleDataRequest implementation for this test to mean anything
      expect(build.entry.module.handleDataRequest).toBeDefined();

      let request = new Request(`${baseUrl}/?_data=routes/junk`, {
        method: "get",
      });

      let result = await handler(request);
      expect(result.status).toBe(403);
      expect(headers.has("X-Remix-Response")).toBe(true);
      expect((await result.json()).message).toBeTruthy();
    });

    test("data request that does not match route surfaces 404 error for boundary", async () => {
      let build = mockServerBuild({
        root: {
          default: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          loader: () => null,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/junk?_data=routes/junk`, {
        method: "get",
      });

      let result = await handler(request);
      expect(result.status).toBe(404);
      expect(headers.has("X-Remix-Response")).toBe(true);
      expect((await result.json()).message).toBeTruthy();
    });

    test("data request calls loader", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/_index": {
          parentId: "root",
          loader: indexLoader,
          index: true,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/?_data=routes/_index`, {
        method: "get",
      });

      let result = await handler(request);
      expect(result.status).toBe(200);
      expect(await result.json()).toBe("index");
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(indexLoader.mock.calls.length).toBe(1);
    });

    test("data request calls loader and responds with generic message and error header", async () => {
      let rootLoader = jest.fn(() => {
        throw new Error("test");
      });
      let testAction = jest.fn(() => {
        return "root";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/test": {
          parentId: "root",
          action: testAction,
          path: "test",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/test?_data=root`, {
        method: "get",
      });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect((await result.json()).message).toBe("Unexpected Server Error");
      expect(headers.has("X-Remix-Response")).toBe(true);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(testAction.mock.calls.length).toBe(0);
    });

    test("data request calls loader and responds with detailed info and error header in development mode", async () => {
      let message =
        "data request loader error logged to console once in dev mode";
      let rootLoader = jest.fn(() => {
        throw new Error(message);
      });
      let testAction = jest.fn(() => {
        return "root";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/test": {
          parentId: "root",
          action: testAction,
          path: "test",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Development);

      let request = new Request(`${baseUrl}/test?_data=root`, {
        method: "get",
      });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect((await result.json()).message).toBe(message);
      expect(headers.has("X-Remix-Response")).toBe(true);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(testAction.mock.calls.length).toBe(0);
      expect(spy.console.mock.calls.length).toBe(1);
    });

    test("data request calls loader and responds with catch header", async () => {
      let rootLoader = jest.fn(() => {
        throw new Response("test", { status: 400 });
      });
      let testAction = jest.fn(() => {
        return "root";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/test": {
          parentId: "root",
          action: testAction,
          path: "test",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/test?_data=root`, {
        method: "get",
      });

      let result = await handler(request);
      expect(result.status).toBe(400);
      expect(await result.text()).toBe("test");
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(testAction.mock.calls.length).toBe(0);
    });

    test("data request calls action", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let testAction = jest.fn(() => {
        return "test";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/test": {
          parentId: "root",
          action: testAction,
          path: "test",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/test?_data=routes/test`, {
        method: "post",
      });

      let result = await handler(request);
      expect(result.status).toBe(200);
      expect(await result.json()).toBe("test");
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(testAction.mock.calls.length).toBe(1);
    });

    test("data request calls action and responds with generic message and error header", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let testAction = jest.fn(() => {
        throw new Error("test");
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/test": {
          parentId: "root",
          action: testAction,
          path: "test",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/test?_data=routes/test`, {
        method: "post",
      });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect((await result.json()).message).toBe("Unexpected Server Error");
      expect(headers.has("X-Remix-Response")).toBe(true);
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(testAction.mock.calls.length).toBe(1);
    });

    test("data request calls action and responds with detailed info and error header in development mode", async () => {
      let message =
        "data request action error logged to console once in dev mode";
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let testAction = jest.fn(() => {
        throw new Error(message);
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/test": {
          parentId: "root",
          action: testAction,
          path: "test",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Development);

      let request = new Request(`${baseUrl}/test?_data=routes/test`, {
        method: "post",
      });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect((await result.json()).message).toBe(message);
      expect(headers.has("X-Remix-Response")).toBe(true);
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(testAction.mock.calls.length).toBe(1);
      expect(spy.console.mock.calls.length).toBe(1);
    });

    test("data request calls action and responds with catch header", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let testAction = jest.fn(() => {
        throw new Response("test", { status: 400 });
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/test": {
          parentId: "root",
          action: testAction,
          path: "test",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/test?_data=routes/test`, {
        method: "post",
      });

      let result = await handler(request);
      expect(result.status).toBe(400);
      expect(await result.text()).toBe("test");
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(testAction.mock.calls.length).toBe(1);
    });

    test("data request calls layout action", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let rootAction = jest.fn(() => {
        return "root";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          action: rootAction,
        },
        "routes/_index": {
          parentId: "root",
          index: true,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/?_data=root`, {
        method: "post",
      });

      let result = await handler(request);
      expect(result.status).toBe(200);
      expect(await result.json()).toBe("root");
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(rootAction.mock.calls.length).toBe(1);
    });

    test("data request calls index action", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexAction = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/_index": {
          parentId: "root",
          action: indexAction,
          index: true,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/?index&_data=routes/_index`, {
        method: "post",
      });

      let result = await handler(request);
      expect(result.status).toBe(200);
      expect(await result.json()).toBe("index");
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(indexAction.mock.calls.length).toBe(1);
    });

    test("data request handleDataRequest redirects are handled", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
        "routes/_index": {
          parentId: "root",
          loader: indexLoader,
          index: true,
        },
      });
      build.entry.module.handleDataRequest.mockImplementation(async () => {
        return new Response(null, {
          status: 302,
          headers: {
            Location: "/redirect",
          },
        });
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/?_data=routes/_index`, {
        method: "get",
      });

      let result = await handler(request);
      expect(result.status).toBe(204);
      expect(result.headers.get("X-Remix-Redirect")).toBe("/redirect");
      expect(result.headers.get("X-Remix-Status")).toBe("302");
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(indexLoader.mock.calls.length).toBe(1);
    });

    test("aborts request", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let handleErrorSpy = jest.fn();
      let build = mockServerBuild(
        {
          root: {
            default: {},
            loader: rootLoader,
          },
          "routes/_index": {
            parentId: "root",
            loader: indexLoader,
            index: true,
          },
        },
        {
          handleError: handleErrorSpy,
        },
      );
      let handler = createRequestHandler(build, ServerMode.Test);

      let controller = new AbortController();
      let request = new Request(`${baseUrl}/?_data=routes/_index`, {
        method: "get",
        signal: controller.signal,
      });

      let resultPromise = handler(request);
      controller.abort();
      let result = await resultPromise;
      expect(result.status).toBe(500);
      let error = await result.json();
      expect(error.message).toBe("This operation was aborted");
      expect(
        error.stack.startsWith("AbortError: This operation was aborted"),
      ).toBe(true);
      expect(handleErrorSpy).toHaveBeenCalledTimes(1);
      expect(handleErrorSpy.mock.calls[0][0] instanceof DOMException).toBe(
        true,
      );
      expect(handleErrorSpy.mock.calls[0][0].name).toBe("AbortError");
      expect(handleErrorSpy.mock.calls[0][0].message).toBe(
        "This operation was aborted",
      );
      expect(handleErrorSpy.mock.calls[0][1].request.method).toBe("GET");
      expect(handleErrorSpy.mock.calls[0][1].request.url).toBe(
        "http://test.com/?_data=routes/_index",
      );
    });
  });

  describe("document requests", () => {
    test("not found document request for no matches and no ErrorBoundary", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/`, {
        method: "get",
      });

      let result = await handler(request);
      expect(result.status).toBe(404);
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!.root.status).toBe(404);
    });

    test("sets root as catch boundary for not found document request", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/`, { method: "get" });

      let result = await handler(request);
      expect(result.status).toBe(404);
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!.root.status).toBe(404);
      expect(context.loaderData).toEqual({});
    });

    test("thrown loader responses bubble up", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexLoader = jest.fn(() => {
        throw new Response(null, { status: 400 });
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          default: {},
          loader: indexLoader,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/`, { method: "get" });

      let result = await handler(request);
      expect(result.status).toBe(400);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(indexLoader.mock.calls.length).toBe(1);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!.root.status).toBe(400);
      expect(context.loaderData).toEqual({
        root: "root",
      });
    });

    test("thrown loader responses catch deep", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexLoader = jest.fn(() => {
        throw new Response(null, { status: 400 });
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          default: {},
          loader: indexLoader,
          ErrorBoundary: {},
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/`, { method: "get" });

      let result = await handler(request);
      expect(result.status).toBe(400);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(indexLoader.mock.calls.length).toBe(1);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!["routes/_index"].status).toBe(400);
      expect(context.loaderData).toEqual({
        root: "root",
      });
    });

    test("thrown action responses bubble up", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let testAction = jest.fn(() => {
        throw new Response(null, { status: 400 });
      });
      let testLoader = jest.fn(() => {
        return "test";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/test": {
          parentId: "root",
          path: "test",
          default: {},
          loader: testLoader,
          action: testAction,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/test`, { method: "post" });

      let result = await handler(request);
      expect(result.status).toBe(400);
      expect(testAction.mock.calls.length).toBe(1);
      // Should not call root loader since it is the boundary route
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(testLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!.root.status).toBe(400);
      expect(context.loaderData).toEqual({});
    });

    test("thrown action responses bubble up for index routes", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexAction = jest.fn(() => {
        throw new Response(null, { status: 400 });
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          default: {},
          loader: indexLoader,
          action: indexAction,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/?index`, { method: "post" });

      let result = await handler(request);
      expect(result.status).toBe(400);
      expect(indexAction.mock.calls.length).toBe(1);
      // Should not call root loader since it is the boundary route
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(indexLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!.root.status).toBe(400);
      expect(context.loaderData).toEqual({});
    });

    test("thrown action responses catch deep", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let testAction = jest.fn(() => {
        throw new Response(null, { status: 400 });
      });
      let testLoader = jest.fn(() => {
        return "test";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/test": {
          parentId: "root",
          path: "test",
          default: {},
          loader: testLoader,
          action: testAction,
          ErrorBoundary: {},
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/test`, { method: "post" });

      let result = await handler(request);
      expect(result.status).toBe(400);
      expect(testAction.mock.calls.length).toBe(1);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(testLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!["routes/test"].status).toBe(400);
      expect(context.loaderData).toEqual({
        root: "root",
      });
    });

    test("thrown action responses catch deep for index routes", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexAction = jest.fn(() => {
        throw new Response(null, { status: 400 });
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          default: {},
          loader: indexLoader,
          action: indexAction,
          ErrorBoundary: {},
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/?index`, { method: "post" });

      let result = await handler(request);
      expect(result.status).toBe(400);
      expect(indexAction.mock.calls.length).toBe(1);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(indexLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!["routes/_index"].status).toBe(400);
      expect(context.loaderData).toEqual({
        root: "root",
      });
    });

    test("thrown loader response after thrown action response bubble up action throw to deepest loader boundary", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let layoutLoader = jest.fn(() => {
        throw new Response("layout", { status: 401 });
      });
      let testAction = jest.fn(() => {
        throw new Response("action", { status: 400 });
      });
      let testLoader = jest.fn(() => {
        return "test";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/__layout": {
          parentId: "root",
          default: {},
          loader: layoutLoader,
          ErrorBoundary: {},
        },
        "routes/__layout/test": {
          parentId: "routes/__layout",
          path: "test",
          default: {},
          loader: testLoader,
          action: testAction,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/test`, { method: "post" });

      let result = await handler(request);
      expect(result.status).toBe(400);
      expect(testAction.mock.calls.length).toBe(1);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(testLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!["routes/__layout"].data).toBe("action");
      expect(context.loaderData).toEqual({
        root: "root",
      });
    });

    test("thrown loader response after thrown index action response bubble up action throw to deepest loader boundary", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let layoutLoader = jest.fn(() => {
        throw new Response("layout", { status: 401 });
      });
      let indexAction = jest.fn(() => {
        throw new Response("action", { status: 400 });
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/__layout": {
          parentId: "root",
          default: {},
          loader: layoutLoader,
          ErrorBoundary: {},
        },
        "routes/__layout/index": {
          parentId: "routes/__layout",
          index: true,
          default: {},
          loader: indexLoader,
          action: indexAction,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/?index`, { method: "post" });

      let result = await handler(request);
      expect(result.status).toBe(400);
      expect(indexAction.mock.calls.length).toBe(1);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(indexLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!["routes/__layout"].data).toBe("action");
      expect(context.loaderData).toEqual({
        root: "root",
      });
    });

    test("loader errors bubble up", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexLoader = jest.fn(() => {
        throw new Error("index");
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          default: {},
          loader: indexLoader,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/`, { method: "get" });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(indexLoader.mock.calls.length).toBe(1);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!.root).toBeInstanceOf(Error);
      expect(context.errors!.root.message).toBe("Unexpected Server Error");
      expect(context.errors!.root.stack).toBeUndefined();
      expect(context.loaderData).toEqual({
        root: "root",
      });
    });

    test("loader errors catch deep", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexLoader = jest.fn(() => {
        throw new Error("index");
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          default: {},
          loader: indexLoader,
          ErrorBoundary: {},
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/`, { method: "get" });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(indexLoader.mock.calls.length).toBe(1);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!["routes/_index"]).toBeInstanceOf(Error);
      expect(context.errors!["routes/_index"].message).toBe(
        "Unexpected Server Error",
      );
      expect(context.errors!["routes/_index"].stack).toBeUndefined();
      expect(context.loaderData).toEqual({
        root: "root",
      });
    });

    test("action errors bubble up", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let testAction = jest.fn(() => {
        throw new Error("test");
      });
      let testLoader = jest.fn(() => {
        return "test";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/test": {
          parentId: "root",
          path: "test",
          default: {},
          loader: testLoader,
          action: testAction,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/test`, { method: "post" });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect(testAction.mock.calls.length).toBe(1);
      // Should not call root loader since it is the boundary route
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(testLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!.root).toBeInstanceOf(Error);
      expect(context.errors!.root.message).toBe("Unexpected Server Error");
      expect(context.errors!.root.stack).toBeUndefined();
      expect(context.loaderData).toEqual({});
    });

    test("action errors bubble up for index routes", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexAction = jest.fn(() => {
        throw new Error("index");
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          default: {},
          loader: indexLoader,
          action: indexAction,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/?index`, { method: "post" });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect(indexAction.mock.calls.length).toBe(1);
      // Should not call root loader since it is the boundary route
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(indexLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!.root).toBeInstanceOf(Error);
      expect(context.errors!.root.message).toBe("Unexpected Server Error");
      expect(context.errors!.root.stack).toBeUndefined();
      expect(context.loaderData).toEqual({});
    });

    test("action errors catch deep", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let testAction = jest.fn(() => {
        throw new Error("test");
      });
      let testLoader = jest.fn(() => {
        return "test";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/test": {
          parentId: "root",
          path: "test",
          default: {},
          loader: testLoader,
          action: testAction,
          ErrorBoundary: {},
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/test`, { method: "post" });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect(testAction.mock.calls.length).toBe(1);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(testLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!["routes/test"]).toBeInstanceOf(Error);
      expect(context.errors!["routes/test"].message).toBe(
        "Unexpected Server Error",
      );
      expect(context.errors!["routes/test"].stack).toBeUndefined();
      expect(context.loaderData).toEqual({
        root: "root",
      });
    });

    test("action errors catch deep for index routes", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexAction = jest.fn(() => {
        throw new Error("index");
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          default: {},
          loader: indexLoader,
          action: indexAction,
          ErrorBoundary: {},
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/?index`, { method: "post" });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect(indexAction.mock.calls.length).toBe(1);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(indexLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!["routes/_index"]).toBeInstanceOf(Error);
      expect(context.errors!["routes/_index"].message).toBe(
        "Unexpected Server Error",
      );
      expect(context.errors!["routes/_index"].stack).toBeUndefined();
      expect(context.loaderData).toEqual({
        root: "root",
      });
    });

    test("loader errors after action error bubble up action error to deepest loader boundary", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let layoutLoader = jest.fn(() => {
        throw new Error("layout");
      });
      let testAction = jest.fn(() => {
        throw new Error("action");
      });
      let testLoader = jest.fn(() => {
        return "test";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/__layout": {
          parentId: "root",
          default: {},
          loader: layoutLoader,
          ErrorBoundary: {},
        },
        "routes/__layout/test": {
          parentId: "routes/__layout",
          path: "test",
          default: {},
          loader: testLoader,
          action: testAction,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/test`, { method: "post" });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect(testAction.mock.calls.length).toBe(1);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(testLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!["routes/__layout"]).toBeInstanceOf(Error);
      expect(context.errors!["routes/__layout"].message).toBe(
        "Unexpected Server Error",
      );
      expect(context.errors!["routes/__layout"].stack).toBeUndefined();
      expect(context.loaderData).toEqual({
        root: "root",
      });
    });

    test("loader errors after index action error bubble up action error to deepest loader boundary", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let layoutLoader = jest.fn(() => {
        throw new Error("layout");
      });
      let indexAction = jest.fn(() => {
        throw new Error("action");
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/__layout": {
          parentId: "root",
          default: {},
          loader: layoutLoader,
          ErrorBoundary: {},
        },
        "routes/__layout/index": {
          parentId: "routes/__layout",
          index: true,
          default: {},
          loader: indexLoader,
          action: indexAction,
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/?index`, { method: "post" });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect(indexAction.mock.calls.length).toBe(1);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(indexLoader.mock.calls.length).toBe(0);
      expect(build.entry.module.default.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(1);
      let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
      expect(context.errors).toBeTruthy();
      expect(context.errors!["routes/__layout"]).toBeInstanceOf(Error);
      expect(context.errors!["routes/__layout"].message).toBe(
        "Unexpected Server Error",
      );
      expect(context.errors!["routes/__layout"].stack).toBeUndefined();
      expect(context.loaderData).toEqual({
        root: "root",
      });
    });

    test("calls handleDocumentRequest again with new error when handleDocumentRequest throws", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          default: {},
          loader: indexLoader,
        },
      });
      let calledBefore = false;
      let ogHandleDocumentRequest = build.entry.module.default;
      build.entry.module.default = jest.fn(function () {
        if (!calledBefore) {
          throw new Error("thrown");
        }
        calledBefore = true;
        return ogHandleDocumentRequest.call(null, ...arguments);
      }) as any;
      let handler = createRequestHandler(build, ServerMode.Development);

      let request = new Request(`${baseUrl}/404`, { method: "get" });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(indexLoader.mock.calls.length).toBe(0);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(2);
      let context = calls[1][3].staticHandlerContext;
      expect(context.errors.root).toBeTruthy();
      expect(context.errors!.root.message).toBe("thrown");
      expect(context.loaderData).toEqual({});
    });

    test("unwraps responses thrown from handleDocumentRequest", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          default: {},
          loader: indexLoader,
        },
      });
      let ogHandleDocumentRequest = build.entry.module.default;
      build.entry.module.default = function (
        _: Request,
        responseStatusCode: number,
      ) {
        if (responseStatusCode === 200) {
          throw new Response("Uh oh!", {
            status: 400,
            statusText: "Bad Request",
          });
        }
        return ogHandleDocumentRequest.call(null, ...arguments);
      } as any;
      let handler = createRequestHandler(build, ServerMode.Development);

      let request = new Request(`${baseUrl}/`, { method: "get" });

      let result = await handler(request);
      expect(result.status).toBe(400);
    });

    test("returns generic message if handleDocumentRequest throws a second time", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          default: {},
          loader: indexLoader,
        },
      });
      let lastThrownError;
      build.entry.module.default = jest.fn(function () {
        lastThrownError = new Error("rofl");
        throw lastThrownError;
      }) as any;
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(`${baseUrl}/`, { method: "get" });

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect(await result.text()).toBe(
        "Unexpected Server Error\n\nError: rofl",
      );
      expect(rootLoader.mock.calls.length).toBe(0);
      expect(indexLoader.mock.calls.length).toBe(0);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(2);
    });

    test("returns more detailed message if handleDocumentRequest throws a second time in development mode", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexLoader = jest.fn(() => {
        return "index";
      });
      let build = mockServerBuild({
        root: {
          path: "/",
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          index: true,
          default: {},
          loader: indexLoader,
        },
      });
      let errorMessage =
        "thrown from handleDocumentRequest and expected to be logged in console only once";
      let lastThrownError;
      build.entry.module.default = jest.fn(function () {
        lastThrownError = new Error(errorMessage);
        errorMessage = "second error thrown from handleDocumentRequest";
        throw lastThrownError;
      }) as any;
      let handler = createRequestHandler(build, ServerMode.Development);

      let request = new Request(`${baseUrl}/`);

      let result = await handler(request);
      expect(result.status).toBe(500);
      expect((await result.text()).includes(errorMessage)).toBe(true);
      expect(rootLoader.mock.calls.length).toBe(1);
      expect(indexLoader.mock.calls.length).toBe(1);

      let calls = build.entry.module.default.mock.calls;
      expect(calls.length).toBe(2);
      expect(spy.console.mock.calls).toEqual([
        [
          new Error(
            "thrown from handleDocumentRequest and expected to be logged in console only once",
          ),
        ],
        [new Error("second error thrown from handleDocumentRequest")],
      ]);
    });

    test("aborts request", async () => {
      let rootLoader = jest.fn(() => {
        return "root";
      });
      let indexLoader = jest.fn(async () => {
        await new Promise((r) => setTimeout(r, 10));
        return "index";
      });
      let handleErrorSpy = jest.fn();
      let build = mockServerBuild(
        {
          root: {
            default: {},
            loader: rootLoader,
          },
          "routes/resource": {
            loader: indexLoader,
            index: true,
            default: {},
          },
        },
        {
          handleError: handleErrorSpy,
        },
      );
      let handler = createRequestHandler(build, ServerMode.Test);

      let controller = new AbortController();
      let request = new Request(`${baseUrl}/`, {
        method: "get",
        signal: controller.signal,
      });

      let resultPromise = handler(request);
      controller.abort();
      let result = await resultPromise;
      expect(result.status).toBe(500);
      expect(build.entry.module.default.mock.calls.length).toBe(0);

      expect(handleErrorSpy).toHaveBeenCalledTimes(1);
      expect(handleErrorSpy.mock.calls[0][0] instanceof DOMException).toBe(
        true,
      );
      expect(handleErrorSpy.mock.calls[0][0].name).toBe("AbortError");
      expect(handleErrorSpy.mock.calls[0][0].message).toBe(
        "This operation was aborted",
      );
      expect(handleErrorSpy.mock.calls[0][1].request.method).toBe("GET");
      expect(handleErrorSpy.mock.calls[0][1].request.url).toBe(
        "http://test.com/",
      );
    });
  });

  describe("manifest requests", () => {
    test("returns manifest patches", async () => {
      let build = mockServerBuild({
        root: {
          default: {},
        },
        "routes/a": {
          path: "a",
        },
        "routes/a.b": {
          path: "a/b",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(
        `${baseUrl}/__manifest?paths=%2Fa&version=${build.assets.version}`,
      );

      let result = await handler(request);
      expect(result.status).toBe(200);
      expect(await result.json()).toEqual({
        "routes/a": {
          hasAction: false,
          hasClientAction: false,
          hasClientLoader: false,
          hasClientMiddleware: false,
          hasErrorBoundary: false,
          hasLoader: false,
          id: "routes/a",
          module: "",
          path: "a",
        },
      });
    });

    test("returns nested manifest patches", async () => {
      let build = mockServerBuild({
        root: {
          default: {},
        },
        "routes/a": {
          path: "a",
        },
        "routes/a.b": {
          path: "b",
          parentId: "routes/a",
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(
        `${baseUrl}/__manifest?paths=%2Fa,%2Fa%2Fb&version=${build.assets.version}`,
      );

      let result = await handler(request);
      expect(result.status).toBe(200);
      expect(await result.json()).toEqual({
        "routes/a": {
          hasAction: false,
          hasClientAction: false,
          hasClientLoader: false,
          hasClientMiddleware: false,
          hasErrorBoundary: false,
          hasLoader: false,
          id: "routes/a",
          module: "",
          path: "a",
        },
        "routes/a.b": {
          hasAction: false,
          hasClientAction: false,
          hasClientLoader: false,
          hasClientMiddleware: false,
          hasErrorBoundary: false,
          hasLoader: false,
          id: "routes/a.b",
          parentId: "routes/a",
          module: "",
          path: "b",
        },
      });
    });

    test("returns all routes when manifest paths exceed the matching budget", async () => {
      let paths = Array.from({ length: 1000 }, (_, i) => `/${i}`).join(",");
      let getManifest = async (build: ReturnType<typeof mockServerBuild>) => {
        let handler = createRequestHandler(build, ServerMode.Test);
        let result = await handler(
          new Request(
            `${baseUrl}/__manifest?paths=${paths}&version=${build.assets.version}`,
          ),
        );
        expect(result.status).toBe(200);
        return Object.keys(await result.json()).sort();
      };

      // A small route tree keeps the same paths within the budget
      let smallBuild = mockServerBuild({
        root: { default: {} },
        "routes/1": { path: "1", parentId: "root" },
        "routes/a": { path: "a", parentId: "root" },
      });
      expect(await getManifest(smallBuild)).toEqual(["root", "routes/1"]);

      let routes: Parameters<typeof mockServerBuild>[0] = {
        root: { default: {} },
      };
      for (let i = 0; i < 100; i++) {
        routes[`routes/r${i}`] = { path: `r${i}`, parentId: "root" };
      }
      let largeBuild = mockServerBuild(routes);
      expect(await getManifest(largeBuild)).toEqual(
        Object.keys(largeBuild.assets.routes).sort(),
      );
    });

    test("returns targeted matches for normal-sized batches on large route trees", async () => {
      let routes: Parameters<typeof mockServerBuild>[0] = {
        root: { default: {} },
      };
      for (let i = 0; i < 2000; i++) {
        routes[`routes/r${i}`] = { path: `r${i}`, parentId: "root" };
      }
      let build = mockServerBuild(routes);
      let handler = createRequestHandler(build, ServerMode.Test);
      let paths = Array.from({ length: 20 }, (_, i) => `/r${i}`).join(",");

      let result = await handler(
        new Request(
          `${baseUrl}/__manifest?paths=${paths}&version=${build.assets.version}`,
        ),
      );
      expect(result.status).toBe(200);
      expect(result.headers.get("X-React-Router-Route-Discovery")).toBeNull();
      expect(Object.keys(await result.json()).sort()).toEqual(
        Array.from({ length: 20 }, (_, i) => `routes/r${i}`)
          .concat(["root"])
          .sort(),
      );
    });

    test("counts paths with and without a leading slash once", async () => {
      let routes: Parameters<typeof mockServerBuild>[0] = {
        root: { default: {} },
      };
      for (let i = 0; i < 2000; i++) {
        routes[`routes/r${i}`] = { path: `r${i}`, parentId: "root" };
      }
      let build = mockServerBuild(routes);
      let handler = createRequestHandler(build, ServerMode.Test);
      // 30 paths written both without and with a leading slash: 60 distinct
      // strings, but only 30 distinct paths once normalized
      let paths = Array.from({ length: 30 }, (_, i) => `r${i}`)
        .concat(Array.from({ length: 30 }, (_, i) => `/r${i}`))
        .join(",");

      let result = await handler(
        new Request(
          `${baseUrl}/__manifest?paths=${paths}&version=${build.assets.version}`,
        ),
      );
      expect(result.status).toBe(200);
      expect(result.headers.get("X-React-Router-Route-Discovery")).toBeNull();
      expect(Object.keys(await result.json()).length).toBe(31);
    });

    test("marks full-route responses so clients switch to initial discovery", async () => {
      let routes: Parameters<typeof mockServerBuild>[0] = {
        root: { default: {} },
      };
      for (let i = 0; i < 2000; i++) {
        routes[`routes/r${i}`] = { path: `r${i}`, parentId: "root" };
      }
      let build = mockServerBuild(routes);
      let handler = createRequestHandler(build, ServerMode.Test);
      let paths = Array.from({ length: 60 }, (_, i) => `/r${i}`).join(",");

      let result = await handler(
        new Request(
          `${baseUrl}/__manifest?paths=${paths}&version=${build.assets.version}`,
        ),
      );
      expect(result.status).toBe(200);
      expect(Object.keys(await result.json()).length).toBe(2001);
      expect(result.headers.get("X-React-Router-Route-Discovery")).toBe(
        "initial",
      );
    });

    test("rejects manifest requests over the URL limit", async () => {
      let build = mockServerBuild({
        root: {
          default: {},
        },
      });
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(
        `${baseUrl}/__manifest?paths=${encodeURIComponent(
          `/${"a".repeat(URL_LIMIT)}`,
        )}&version=${build.assets.version}`,
      );

      let result = await handler(request);
      expect(result.status).toBe(400);
    });

    test("disabled when route discovery is disabled", async () => {
      let build = mockServerBuild(
        {
          root: {
            default: {},
          },
          "routes/a": {
            path: "a",
          },
          "routes/a.b": {
            path: "a/b",
          },
        },
        {
          routeDiscovery: {
            mode: "initial",
            manifestPath: "",
          },
        },
      );
      let handler = createRequestHandler(build, ServerMode.Test);

      let request = new Request(
        `${baseUrl}/__manifest?paths=%2Fa&version=${build.assets.version}`,
      );

      let result = await handler(request);
      expect(result.status).toBe(404);
      expect(await result.text()).toBe("");
    });
  });

  test("provides load context to server entrypoint", async () => {
    let rootLoader = jest.fn(() => {
      return "root";
    });
    let indexLoader = jest.fn(() => {
      return "index";
    });
    let loadValueContext = createContext<string>();
    let build = mockServerBuild(
      {
        root: {
          default: {},
          loader: rootLoader,
          ErrorBoundary: {},
        },
        "routes/_index": {
          parentId: "root",
          default: {},
          loader: indexLoader,
        },
      },
      {
        handleDocumentRequest(
          request,
          responseStatusCode,
          responseHeaders,
          _remixContext,
          loadContext,
        ) {
          return new Response(loadContext.get(loadValueContext), {
            status: responseStatusCode,
            headers: responseHeaders,
          });
        },
      },
    );

    let handler = createRequestHandler(build, ServerMode.Development);
    let request = new Request(`${baseUrl}/`, { method: "get" });
    let loadContext = new RouterContextProvider(
      new Map([[loadValueContext, "load-value"]]),
    );

    let result = await handler(request, loadContext);
    expect(await result.text()).toBe("load-value");
  });

  describe("lazy dev server routes", () => {
    it("loads only matched routes for document, data, resource, and 404 requests", async () => {
      let loadRoot = jest.fn(async () => ({
        default: {},
        ErrorBoundary: {},
        loader: () => "root-data",
      }));
      let loadIndex = jest.fn(async () => ({
        default: {},
        loader: () => "index-data",
      }));
      let loadResource = jest.fn(async () => ({
        loader: () => new Response("resource-body"),
      }));
      let loadUnvisited = jest.fn(async () => ({
        default: {},
        loader: () => "unvisited-data",
      }));

      let build = mockServerBuild(
        {
          root: { path: "", load: loadRoot },
          "routes/_index": { parentId: "root", index: true, load: loadIndex },
          "routes/api": { parentId: "root", path: "api", load: loadResource },
          "routes/unvisited": {
            parentId: "root",
            path: "unvisited",
            load: loadUnvisited,
          },
        },
        {
          handleDocumentRequest(_req, status, headers, entryContext) {
            return new Response(
              JSON.stringify(entryContext.staticHandlerContext.loaderData),
              { status, headers },
            );
          },
        },
      );

      let handler = createRequestHandler(build, ServerMode.Development);

      // Manifest requests do not need to load any server route modules
      let manifestRes = await handler(
        new Request(
          `${baseUrl}/__manifest?paths=%2F&version=${build.assets.version}`,
        ),
      );
      expect(manifestRes.status).toBe(200);
      expect(loadRoot).not.toHaveBeenCalled();
      expect(loadIndex).not.toHaveBeenCalled();
      expect(loadResource).not.toHaveBeenCalled();
      expect(loadUnvisited).not.toHaveBeenCalled();

      // Document request loads only root + matched index route
      let docRes = await handler(new Request(`${baseUrl}/`));
      expect(docRes.status).toBe(200);
      expect(await docRes.json()).toEqual({
        root: "root-data",
        "routes/_index": "index-data",
      });
      expect(loadRoot).toHaveBeenCalledTimes(1);
      expect(loadIndex).toHaveBeenCalledTimes(1);
      expect(loadResource).not.toHaveBeenCalled();
      expect(loadUnvisited).not.toHaveBeenCalled();

      // Single-fetch .data request works without loading unvisited routes
      let dataRes = await handler(new Request(`${baseUrl}/_.data`));
      expect(dataRes.status).toBe(200);
      expect(await dataRes.text()).toContain("index-data");
      expect(loadUnvisited).not.toHaveBeenCalled();

      // Resource route is detected after lazy load and served as a resource response
      let resourceRes = await handler(new Request(`${baseUrl}/api`));
      expect(resourceRes.status).toBe(200);
      expect(await resourceRes.text()).toBe("resource-body");
      expect(loadResource).toHaveBeenCalledTimes(1);
      expect(loadUnvisited).not.toHaveBeenCalled();

      // 404 loads root without loading unvisited routes
      let notFoundRes = await handler(new Request(`${baseUrl}/does-not-exist`));
      expect(notFoundRes.status).toBe(404);
      expect(loadUnvisited).not.toHaveBeenCalled();
    });

    it("picks up updated route modules returned by load() on subsequent requests", async () => {
      let version = 1;
      let build = mockServerBuild(
        {
          root: {
            path: "",
            load: async () => ({ default: {}, ErrorBoundary: {} }),
          },
          "routes/_index": {
            parentId: "root",
            index: true,
            load: async () => ({
              default: {},
              loader: () => `v${version}`,
            }),
          },
        },
        {
          handleDocumentRequest(_req, status, headers, entryContext) {
            return new Response(
              JSON.stringify(entryContext.staticHandlerContext.loaderData),
              { status, headers },
            );
          },
        },
      );

      let handler = createRequestHandler(build, ServerMode.Development);

      let res1 = await handler(new Request(`${baseUrl}/`));
      expect(await res1.json()).toEqual({ "routes/_index": "v1" });

      version = 2;
      let res2 = await handler(new Request(`${baseUrl}/`));
      expect(await res2.json()).toEqual({ "routes/_index": "v2" });
    });

    it("rebuilds staticHandler safely under concurrent overlapping lazy loads", async () => {
      let releaseSlowRoute!: () => void;
      let slowGate = new Promise<void>((resolve) => {
        releaseSlowRoute = resolve;
      });
      let rootModule = {
        default: {},
        ErrorBoundary: {},
        loader: () => "root-loaded",
      };
      let fastModule = {
        default: {},
        loader: () => "fast-loaded",
      };
      let slowModule = {
        default: {},
        loader: () => "slow-loaded",
      };

      let build = mockServerBuild(
        {
          root: {
            path: "",
            load: async () => rootModule,
          },
          "routes/slow": {
            parentId: "root",
            path: "slow",
            load: async () => {
              await slowGate;
              return slowModule;
            },
          },
          "routes/fast": {
            parentId: "root",
            path: "fast",
            load: async () => fastModule,
          },
        },
        {
          handleDocumentRequest(_req, status, headers, entryContext) {
            return new Response(
              JSON.stringify(entryContext.staticHandlerContext.loaderData),
              { status, headers },
            );
          },
        },
      );

      let handler = createRequestHandler(build, ServerMode.Development);

      // Start /slow first so its root load resolves while /slow is still pending
      let slowPromise = handler(new Request(`${baseUrl}/slow`));
      await setImmediate();
      let fastRes = await handler(new Request(`${baseUrl}/fast`));
      expect(await fastRes.json()).toEqual({
        root: "root-loaded",
        "routes/fast": "fast-loaded",
      });

      releaseSlowRoute();
      let slowRes = await slowPromise;
      expect(await slowRes.json()).toEqual({
        root: "root-loaded",
        "routes/slow": "slow-loaded",
      });
    });
  });
});
