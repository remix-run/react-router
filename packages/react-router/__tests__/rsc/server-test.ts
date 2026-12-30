import * as React from "react";
import { renderToReadableStream } from "react-dom/server.edge";
import { renderToString } from "react-dom/server.node";

import {
  Await,
  matchRSCServerRequest,
  type RSCMatch,
  type RSCRouteConfigEntry,
} from "../../lib/rsc/server.rsc";
import {
  RSCStaticRouter,
  routeRSCServerRequest,
} from "../../lib/rsc/server.ssr";
import { URL_LIMIT } from "../../lib/dom/ssr/fog-of-war";
import { encodeRoutesParam } from "../../lib/dom/ssr/single-fetch";
import type { MiddlewareFunction } from "../../lib/router/utils";
import { data, redirect } from "../../lib/router/utils";

describe("RSC server", () => {
  describe("Await", () => {
    describe.each(["resolve", "unstable_promise"] as const)("%s", (prop) => {
      test.each(["Value", undefined, null, false, 0, ""])(
        "supplies the resolved value to children: %p",
        async (value) => {
          let received: unknown = "unset";
          await Await({
            ...(prop === "unstable_promise"
              ? { unstable_promise: value }
              : { resolve: value }),
            children(data) {
              received = data;
              return null;
            },
          });
          expect(received).toBe(value);
        },
      );

      test("supplies fulfilled promises to children", async () => {
        let promise = Promise.resolve("Value");
        let received: unknown;
        await Await({
          ...(prop === "unstable_promise"
            ? { unstable_promise: promise }
            : { resolve: promise }),
          children(value) {
            received = value;
            return null;
          },
        });
        expect(received).toBe("Value");
      });

      test("propagates rejections without an errorElement", async () => {
        let error = new Error("Rejected");
        let promise = Promise.reject(error);
        promise.catch(() => {});
        await expect(
          Await({
            ...(prop === "unstable_promise"
              ? { unstable_promise: promise }
              : { resolve: promise }),
            children: "Success",
          }),
        ).rejects.toBe(error);
      });

      test("propagates child render errors past errorElement", async () => {
        let error = new Error("Render failed");
        await expect(
          Await({
            ...(prop === "unstable_promise"
              ? { unstable_promise: "Value" }
              : { resolve: "Value" }),
            children() {
              throw error;
            },
            errorElement: "Await error",
          }),
        ).rejects.toBe(error);
      });

      test.each([undefined, null, false, 0, "", NaN, 0n])(
        "propagates rejections with falsy errorElement=%p",
        async (errorElement) => {
          let error = new Error("Rejected");
          let promise = Promise.reject(error);
          await expect(
            Await({
              ...(prop === "unstable_promise"
                ? { unstable_promise: promise }
                : { resolve: promise }),
              children: "Success",
              errorElement,
            }),
          ).rejects.toBe(error);
        },
      );

      test("renders an empty fragment errorElement on rejection", async () => {
        let promise = Promise.reject(new Error("Rejected"));
        let result = await Await({
          ...(prop === "unstable_promise"
            ? { unstable_promise: promise }
            : { resolve: promise }),
          children: "Success",
          errorElement: React.createElement(React.Fragment),
        });
        expect(renderToString(result)).toBe("");
      });
    });

    test("accepts promise-like values", async () => {
      let received: unknown;
      await Await({
        unstable_promise: {
          then(resolve: (value: string) => void) {
            resolve("Thenable");
          },
        },
        children(value) {
          received = value;
          return null;
        },
      });
      expect(received).toBe("Thenable");
    });

    test.each([{}, { resolve: undefined, unstable_promise: undefined }])(
      "requires exactly one promise prop: %p",
      async (props) => {
        await expect(
          Await({ ...props, children: null } as any),
        ).rejects.toThrow(
          "<Await> requires exactly one of `resolve` or `unstable_promise`",
        );
      },
    );
  });

  test("reuses the static handler route matcher after exploding lazy routes", async () => {
    let childRoute: RSCRouteConfigEntry = {
      id: "child",
      path: "child",
      lazy: async () => {
        // Mutate the source route tree so compiling it again would fail. The
        // static handler's enhanced route tree and matcher should be reused.
        childRoute.path = "/invalid";
        return { Component: () => null };
      },
    };
    let match: RSCMatch | undefined;

    let response = await matchRSCServerRequest({
      createTemporaryReferenceSet: () => ({}),
      request: new Request("https://remix.run/parent/child"),
      routes: [
        {
          id: "parent",
          path: "/parent",
          children: [childRoute],
        },
      ],
      generateResponse(nextMatch) {
        match = nextMatch;
        return new Response(null, { status: nextMatch.statusCode });
      },
    });

    expect(response.status).toBe(200);
    expect(match?.payload.type).toBe("render");
  });

  test("runs eager and lazy middleware before resource loaders", async () => {
    let calls: string[] = [];
    let lazyModule: Awaited<
      ReturnType<NonNullable<RSCRouteConfigEntry["lazy"]>>
    > = {
      middleware: [
        async (_, next) => {
          calls.push("lazy middleware");
          let response = await next();
          response.headers.set("X-Lazy-Middleware", "true");
          return response;
        },
      ],
      loader() {
        calls.push("loader");
        return new Response("Resource body");
      },
    };

    let response = await matchRSCServerRequest({
      createTemporaryReferenceSet: () => ({}),
      request: new Request("https://remix.run/resource"),
      routes: [
        {
          id: "root",
          path: "/",
          middleware: [
            async (_, next) => {
              calls.push("eager middleware");
              return next();
            },
          ],
          children: [
            { id: "resource", path: "resource", lazy: async () => lazyModule },
          ],
        },
      ],
      generateResponse() {
        throw new Error("Resource response should not be encoded as Flight");
      },
    });

    expect(calls).toEqual(["eager middleware", "lazy middleware", "loader"]);
    expect(response.headers.get("X-Lazy-Middleware")).toBe("true");
    expect(response.headers.get("React-Router-Resource")).toBe("true");
    expect(await response.text()).toBe("Resource body");
  });

  test("only runs the loaders in the _routes param", async () => {
    let calls: string[] = [];
    let loader = (id: string) => () => {
      calls.push(id);
      return id;
    };

    await matchRSCServerRequest({
      createTemporaryReferenceSet: () => ({}),
      request: new Request(
        `https://remix.run/child.rsc?${new URLSearchParams({
          _routes: encodeRoutesParam(["routes/a,b"]),
        })}`,
      ),
      routes: [
        {
          id: "root",
          path: "/",
          loader: loader("root"),
          Component: () => null,
          children: [
            {
              id: "routes/a,b",
              path: "child",
              loader: loader("routes/a,b"),
              Component: () => null,
            },
          ],
        },
      ],
      generateResponse(match) {
        return new Response(null, { status: match.statusCode });
      },
    });

    expect(calls).toEqual(["routes/a,b"]);
  });

  describe(".data suffixes", () => {
    function getRoutes(calls: string[]): RSCRouteConfigEntry[] {
      let lazyHandlers = (name: string) => ({
        loader() {
          calls.push(`${name} loader`);
          return name;
        },
        action() {
          calls.push(`${name} action`);
          return name;
        },
        Component: () => null,
      });
      return [
        {
          id: "root",
          path: "/",
          Component: () => null,
          children: [
            {
              id: "protected",
              lazy: async () => ({
                middleware: [
                  () => {
                    calls.push("protected middleware");
                    throw redirect("/login");
                  },
                ],
                Component: () => null,
              }),
              children: [
                {
                  id: "account",
                  path: "account",
                  lazy: async () => lazyHandlers("account"),
                },
                {
                  id: "report",
                  path: "report.data",
                  lazy: async () => lazyHandlers("report"),
                },
              ],
            },
          ],
        },
      ];
    }

    async function request(method: string, path: string) {
      let calls: string[] = [];
      let match: RSCMatch | undefined;
      let response = await matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        request: new Request(`https://remix.run${path}`, {
          method,
          ...(method === "POST"
            ? {
                body: new URLSearchParams({ intent: "mutate" }),
                headers: { Origin: "https://remix.run" },
              }
            : {}),
        }),
        onError() {},
        routes: getRoutes(calls),
        generateResponse(nextMatch) {
          match = nextMatch;
          return new Response(null, { status: nextMatch.statusCode });
        },
      });
      return { calls, match, response };
    }

    test.each([
      ["GET", "/account.data"],
      ["GET", "/account.data.rsc"],
      ["GET", "/account/_.data"],
      ["GET", "/account/_.data.rsc"],
      ["POST", "/account.data"],
      ["POST", "/account.data.rsc"],
    ])(
      "%s %s does not match the route without the suffix",
      async (method, path) => {
        let { calls, response } = await request(method, path);
        expect(response.status).toBe(404);
        expect(calls).toEqual([]);
      },
    );

    test.each([
      ["GET", "/report.data"],
      ["GET", "/report.data.rsc"],
      ["POST", "/report.data"],
      ["POST", "/report.data.rsc"],
    ])(
      "%s %s runs lazy middleware for a route whose path ends in .data",
      async (method, path) => {
        let { calls, match } = await request(method, path);
        expect(match?.payload.type).toBe("redirect");
        expect(calls).toEqual(["protected middleware"]);
      },
    );

    test.each(["/account", "/account.rsc"])(
      "GET %s runs lazy middleware from a parent route",
      async (path) => {
        let { calls, match } = await request("GET", path);
        expect(match?.payload.type).toBe("redirect");
        expect(calls).toEqual(["protected middleware"]);
      },
    );
  });

  describe("request validation", () => {
    describe.each(["/action", "/action.rsc"])("%s", (pathname) => {
      test.each(["POST", "PUT", "PATCH", "DELETE"])(
        "returns 400 for invalid %s requests",
        async (method) => {
          let calls: string[] = [];
          let errors: unknown[] = [];
          let request = new Request(`https://remix.run${pathname}`, {
            method,
            headers: { Origin: "https://other.example" },
            body: "intent=mutate",
          });
          let response = await matchRSCServerRequest({
            createTemporaryReferenceSet: () => ({}),
            request,
            onError: (error) => errors.push(error),
            routes: [
              {
                id: "action",
                path: "/action",
                Component: () => null,
                middleware: [
                  async (_, next) => {
                    calls.push("middleware");
                    return next();
                  },
                ],
                loader() {
                  calls.push("loader");
                  return null;
                },
                action() {
                  calls.push("action");
                  return null;
                },
              },
            ],
            generateResponse(match) {
              calls.push("generateResponse");
              return new Response("Encoded Flight", {
                status: match.statusCode,
              });
            },
          });

          expect(response.status).toBe(400);
          expect(calls).toEqual([]);
          expect(errors).toHaveLength(1);
          expect(errors[0]).toBeInstanceOf(Error);

          let result = await routeRSCServerRequest({
            request,
            serverResponse: response,
            createFromReadableStream() {
              throw new Error("Rejected requests should not decode Flight");
            },
            renderHTML() {
              throw new Error("Rejected requests should not render HTML");
            },
          });
          expect(result).toBe(response);
          expect(await result.text()).toBe("Bad Request");
        },
      );
    });

    test.each([
      { origin: "https://remix.run", allowedActionOrigins: undefined },
      {
        origin: "https://trusted.example",
        allowedActionOrigins: ["trusted.example"],
      },
    ])("processes valid submissions from $origin", async (options) => {
      let calls: string[] = [];
      let response = await matchRSCServerRequest({
        allowedActionOrigins: options.allowedActionOrigins,
        createTemporaryReferenceSet: () => ({}),
        request: new Request("https://remix.run/action", {
          method: "POST",
          headers: { Origin: options.origin },
          body: "intent=mutate",
        }),
        routes: [
          {
            id: "action",
            path: "/action",
            Component: () => null,
            middleware: [
              async ({ request }, next) => {
                calls.push(`middleware ${request.method}`);
                return next();
              },
            ],
            action() {
              calls.push("action");
              return null;
            },
          },
        ],
        generateResponse(match) {
          return new Response("Encoded Flight", { status: match.statusCode });
        },
      });

      expect(response.status).toBe(200);
      expect(calls).toEqual(["middleware POST", "action"]);
    });
  });

  describe("manifest requests", () => {
    test("rejects manifest requests over the URL limit", async () => {
      let path = `/${"a".repeat(URL_LIMIT)}.manifest`;

      let { response, match } = await matchManifestRequest(
        new Request(`https://remix.run${path}`),
        [],
      );

      expect(response.status).toBe(400);
      expect(match).toBeUndefined();
    });

    test("signals a reload when the client version does not match", async () => {
      let { response, match } = await matchManifestRequest(
        new Request("https://remix.run/path.manifest?version=old"),
        [],
        "new",
      );

      expect(response.status).toBe(204);
      expect(response.headers.get("X-Remix-Reload-Document")).toBe("true");
      expect(match).toBeUndefined();
    });

    test("returns patches when the client version matches", async () => {
      let { response, match } = await matchManifestRequest(
        new Request("https://remix.run/path.manifest?version=current"),
        [],
        "current",
      );

      expect(response.status).toBe(200);
      expect(match?.payload.type).toBe("manifest");
    });

    test.each([
      ["a manifest", "/path.manifest?version=current", 200],
      ["a version mismatch", "/path.manifest?version=old", 204],
      ["a URL over the limit", `/${"a".repeat(URL_LIMIT)}.manifest`, 400],
    ])("passes %s through SSR", async (_, path, status) => {
      let request = new Request(`https://remix.run${path}`);
      let { response: serverResponse } = await matchManifestRequest(
        request,
        [],
        "current",
      );
      let response = await routeRSCServerRequest({
        request,
        serverResponse,
        createFromReadableStream() {
          throw new Error("Should not decode as Flight");
        },
        renderHTML() {
          throw new Error("Should not render HTML");
        },
      });

      expect(response).toBe(serverResponse);
      expect(response.status).toBe(status);
    });

    test.each([
      ["/_.manifest", undefined],
      ["/.manifest", undefined],
      ["/base/_.manifest", "/base"],
    ])("returns root route patches for %s", async (path, basename) => {
      let { match } = await matchManifestRequest(
        new Request(`https://remix.run${path}`),
        [
          { id: "index", index: true, Component: () => null },
          { id: "splat", path: "*", Component: () => null },
        ],
        undefined,
        { basename },
      );
      if (match?.payload.type !== "manifest") {
        throw new Error("Expected a manifest payload");
      }
      let patches = await match.payload.patches;
      expect(patches.map((patch) => patch.id)).toEqual(["index"]);
    });

    describe("with a custom manifestPath", () => {
      let routes: RSCRouteConfigEntry[] = [
        { id: "a", path: "a", Component: () => null },
        { id: "b", path: "b", Component: () => null },
        { id: "file", path: "files/:name", Component: () => null },
        { id: "splat", path: "*", Component: () => null },
      ];

      async function getPayload(path: string, basename?: string) {
        let { response, match } = await matchManifestRequest(
          new Request(`https://remix.run${path}`),
          routes,
          "current",
          {
            basename,
            routeDiscovery: { mode: "lazy", manifestPath: "/custom-manifest" },
          },
        );
        return { response, payload: match?.payload };
      }

      test.each([
        ["", undefined],
        ["/base", "/base"],
        ["/base", "/base/"],
      ])(
        "serves patches from the path below %j (basename: %j)",
        async (prefix, basename) => {
          let { payload } = await getPayload(
            `${prefix}/custom-manifest?paths=${prefix}/a,${prefix}/b&version=current`,
            basename,
          );
          if (payload?.type !== "manifest") {
            throw new Error("Expected a manifest payload");
          }
          let patches = await payload.patches;
          expect(patches.map((patch) => patch.id)).toEqual(["a", "b"]);
        },
      );

      test("matches a path that is encoded in the URL", async () => {
        let { match } = await matchManifestRequest(
          new Request("https://remix.run/café-manifest?paths=/a"),
          routes,
          undefined,
          { routeDiscovery: { mode: "lazy", manifestPath: "/café-manifest" } },
        );
        expect(match?.payload.type).toBe("manifest");
      });

      test("returns no patches without paths", async () => {
        let { payload } = await getPayload("/custom-manifest?version=current");
        if (payload?.type !== "manifest") {
          throw new Error("Expected a manifest payload");
        }
        expect(await payload.patches).toEqual([]);
      });

      test("checks the client version", async () => {
        let { response } = await getPayload(
          "/custom-manifest?paths=/a&version=old",
        );
        expect(response.status).toBe(204);
        expect(response.headers.get("X-Remix-Reload-Document")).toBe("true");
      });

      test("matches routes for `.manifest` URLs", async () => {
        let { payload } = await getPayload("/files/report.manifest");
        if (payload?.type !== "render") {
          throw new Error("Expected a render payload");
        }
        expect(
          payload.matches.map((match) => [match.id, match.params]),
        ).toEqual([["file", { name: "report.manifest" }]]);
      });
    });

    describe("large route trees", () => {
      let routes: RSCRouteConfigEntry[] = [
        {
          id: "root",
          path: "",
          Component: () => null,
          children: Array.from({ length: 2000 }, (_, i) => ({
            id: `r${i}`,
            path: `r${i}`,
          })),
        },
      ];

      async function getManifestMatch(paths: string[]) {
        let { response, match } = await matchManifestRequest(
          new Request(`https://remix.run/_.manifest?paths=${paths.join(",")}`),
          routes,
        );
        expect(response.status).toBe(200);
        if (match?.payload.type !== "manifest") {
          throw new Error("Expected a manifest payload");
        }
        return {
          ids: (await match.payload.patches).map((patch) => patch.id),
          routeDiscovery: (match.payload as any).routeDiscovery,
        };
      }

      test("returns targeted patches for normal-sized batches", async () => {
        let paths = Array.from({ length: 20 }, (_, i) => `/r${i}`);
        let { ids, routeDiscovery } = await getManifestMatch(paths);
        expect(ids.sort()).toEqual(
          ["root", ...paths.map((p) => p.slice(1))].sort(),
        );
        expect(routeDiscovery).toBeUndefined();
      });

      test("counts paths with and without a leading slash once", async () => {
        // 60 distinct strings, but only 30 distinct paths once normalized
        let paths = Array.from({ length: 30 }, (_, i) => `r${i}`).concat(
          Array.from({ length: 30 }, (_, i) => `/r${i}`),
        );
        let { ids, routeDiscovery } = await getManifestMatch(paths);
        expect(ids.length).toBe(31);
        expect(routeDiscovery).toBeUndefined();
      });

      test("tells the client when it receives all routes", async () => {
        let paths = Array.from({ length: 60 }, (_, i) => `/r${i}`);
        let { ids, routeDiscovery } = await getManifestMatch(paths);
        expect(ids.length).toBe(2001);
        expect(routeDiscovery).toEqual({ mode: "initial" });
      });
    });

    describe("matching budget", () => {
      let children: RSCRouteConfigEntry[] = Array.from(
        { length: 100 },
        (_, i) => ({ id: `r${i}`, path: `r${i}` }),
      );
      let routes: RSCRouteConfigEntry[] = [
        { id: "root", path: "", Component: () => null, children },
        { id: "sibling", path: "sibling", Component: () => null },
      ];

      async function getPatchIds(paths: string[]) {
        let { response, match } = await matchManifestRequest(
          new Request(`https://remix.run/_.manifest?paths=${paths.join(",")}`),
          routes,
        );
        expect(response.status).toBe(200);
        if (match?.payload.type !== "manifest") {
          throw new Error("Expected a manifest payload");
        }
        return (await match.payload.patches).map((patch) => patch.id);
      }

      test("returns all route patches when paths exceed the budget", async () => {
        let paths = Array.from({ length: 1000 }, (_, i) => `/${i}`);
        expect(await getPatchIds(paths)).toEqual([
          "root",
          ...children.map((r) => r.id),
          "sibling",
        ]);
      });

      test("counts repeated paths once", async () => {
        let paths = Array.from({ length: 1000 }, () => "/r1");
        expect(await getPatchIds(paths)).toEqual(["root", "r1"]);
      });
    });
  });

  describe("route discovery patches", () => {
    function clientReference<T extends object>(value: T) {
      return Object.assign(value, {
        $$typeof: Symbol.for("react.client.reference"),
      });
    }

    function getRoutes() {
      let calls: string[] = [];
      let ServerLayout = ({ children }: { children?: React.ReactNode }) => {
        calls.push("server layout");
        return React.createElement(React.Fragment, null, children);
      };
      let ServerErrorBoundary = () => {
        calls.push("server error boundary");
        return React.createElement("p", null, "Protected");
      };
      let ClientLayout = clientReference(
        ({ children }: { children?: React.ReactNode }) => children,
      );
      let ClientErrorBoundary = clientReference(() => null);
      let routes: RSCRouteConfigEntry[] = [
        {
          id: "root",
          path: "",
          Component: () => null,
          children: [
            {
              id: "protected",
              path: "protected",
              middleware: [
                async (_, next) => {
                  calls.push("middleware");
                  return next();
                },
              ],
              Component: () => null,
              Layout: ServerLayout,
              ErrorBoundary: ServerErrorBoundary,
              children: [
                {
                  id: "server-layout",
                  path: "server-layout",
                  Component: () => null,
                  Layout: ServerLayout,
                  ErrorBoundary: ClientErrorBoundary,
                  children: [
                    {
                      id: "client",
                      path: "client",
                      Component: () => null,
                      Layout: ClientLayout,
                      ErrorBoundary: ClientErrorBoundary,
                    },
                  ],
                },
              ],
            },
          ],
        },
      ];
      return { calls, routes };
    }

    async function getPatches(
      request: Request,
      routeDiscovery?: { mode: "initial" },
    ) {
      let { calls, routes } = getRoutes();
      let match: RSCMatch | undefined;
      await matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        request,
        onError() {},
        routes,
        routeDiscovery,
        generateResponse(nextMatch) {
          match = nextMatch;
          return new Response(null, { status: nextMatch.statusCode });
        },
      });
      let payload = match?.payload;
      if (payload?.type !== "render" && payload?.type !== "manifest") {
        throw new Error("Expected a render or manifest payload");
      }
      let patches = Object.fromEntries(
        (await payload.patches)!.map((patch) => [patch.id, patch]),
      );
      // Render the patches the way Flight would when serializing them
      Object.values(patches).forEach((patch) => {
        if (patch.errorElement) {
          renderToString(patch.errorElement);
        }
      });
      return { calls, patches };
    }

    test.each([
      [
        "lazy discovery",
        "/protected/server-layout/client/extra.rsc",
        undefined,
      ],
      ["initial discovery", "/", { mode: "initial" as const }],
      ["manifest", "/protected/server-layout/client.manifest", undefined],
      [
        "initial discovery manifest",
        "/_.manifest",
        { mode: "initial" as const },
      ],
    ])(
      "%s omits server error UI from patches",
      async (_, path, routeDiscovery) => {
        let { calls, patches } = await getPatches(
          new Request(`https://remix.run${path}`),
          routeDiscovery,
        );
        expect(calls).toEqual([]);
        expect(patches.protected).toBeDefined();
        expect(patches.protected.errorElement).toBeUndefined();
        expect(patches["server-layout"]).toBeDefined();
        expect(patches["server-layout"].errorElement).toBeUndefined();
        expect(patches.client).toBeDefined();
        expect(patches.client.errorElement).toBeDefined();
      },
    );

    test("renders server error UI for a matched route after its middleware", async () => {
      let { calls, routes } = getRoutes();
      let match: RSCMatch | undefined;
      await matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        request: new Request("https://remix.run/protected.rsc"),
        routes,
        generateResponse(nextMatch) {
          match = nextMatch;
          return new Response(null, { status: nextMatch.statusCode });
        },
      });
      if (match?.payload.type !== "render") {
        throw new Error("Expected a render payload");
      }
      let protectedMatch = match.payload.matches.find(
        (m) => m.id === "protected",
      );
      renderToString(protectedMatch!.errorElement!);
      expect(calls).toEqual([
        "middleware",
        "server layout",
        "server error boundary",
      ]);
    });
  });

  describe("request methods", () => {
    test.each(["GET", "HEAD"])(
      "handles %s resource responses",
      async (method) => {
        let finishCancellation = () => {};
        let cancel = jest.fn(
          () =>
            new Promise<void>((_, reject) => {
              finishCancellation = () => reject(new Error("Stream closed"));
            }),
        );
        let body = new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("Hello"));
          },
          pull(controller) {
            controller.close();
          },
          cancel,
        });
        let middlewareHasBody = false;
        let response = await matchRSCServerRequest({
          createTemporaryReferenceSet: () => ({}),
          request: new Request("https://remix.run/resource", { method }),
          routes: [
            {
              id: "resource",
              path: "/resource",
              middleware: [
                async (_, next) => {
                  let response = await next();
                  middlewareHasBody = response.body !== null;
                  response.headers.set("X-Middleware", "yes");
                  return response;
                },
              ],
              loader: () =>
                new Response(body, {
                  status: 201,
                  statusText: "Created",
                  headers: {
                    "Content-Type": "text/plain",
                    "Content-Length": "5",
                  },
                }),
            },
          ],
          generateResponse() {
            throw new Error(
              "Resource response should not be encoded as Flight",
            );
          },
        });

        expect(middlewareHasBody).toBe(true);
        expect(response.status).toBe(201);
        expect(response.statusText).toBe("Created");
        expect(response.headers.get("Content-Type")).toBe("text/plain");
        expect(response.headers.get("Content-Length")).toBe("5");
        expect(response.headers.get("X-Middleware")).toBe("yes");
        expect(response.body === null).toBe(method === "HEAD");
        expect(await response.text()).toBe(method === "HEAD" ? "" : "Hello");
        expect(cancel).toHaveBeenCalledTimes(method === "HEAD" ? 1 : 0);
        finishCancellation();
        await new Promise((resolve) => setTimeout(resolve, 0));
      },
    );

    test("preserves HEAD Flight bodies for SSR rendering", async () => {
      let response = await matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        request: new Request("https://remix.run/", { method: "HEAD" }),
        routes: [{ id: "root", path: "/", Component: () => null }],
        generateResponse: () => new Response("Encoded Flight"),
      });

      expect(response.headers.get("React-Router-Resource")).toBeNull();
      expect(await response.text()).toBe("Encoded Flight");
    });
  });

  describe("middleware short-circuit responses", () => {
    test("preserves cached Flight responses returned by middleware", async () => {
      let cachedResponse: Response | undefined;
      let renderCount = 0;
      let routes: RSCRouteConfigEntry[] = [
        {
          id: "root",
          path: "/",
          Component: () => null,
          middleware: [
            async (_, next) => {
              if (cachedResponse) {
                return cachedResponse.clone();
              }
              let response = await next();
              cachedResponse = response.clone();
              return response;
            },
          ],
        },
      ];
      let generateResponse = (match: RSCMatch) => {
        renderCount++;
        return new Response("Encoded Flight", {
          status: match.statusCode,
          headers: match.headers,
        });
      };

      for (let i = 0; i < 2; i++) {
        let response = await matchRSCServerRequest({
          createTemporaryReferenceSet: () => ({}),
          request: new Request("https://remix.run/"),
          routes,
          generateResponse,
        });

        expect(response.headers.get("React-Router-Resource")).toBeNull();
        expect(await response.text()).toBe("Encoded Flight");
      }

      expect(renderCount).toBe(1);
      expect(cachedResponse?.headers.get("Content-Type")).toBe(
        "text/x-component",
      );
    });

    test.each(["return", "throw"])(
      "passes through resource route middleware responses (%s)",
      async (behavior) => {
        let request = new Request("https://remix.run/resource");
        let serverResponse = await matchRSCServerRequest({
          createTemporaryReferenceSet: () => ({}),
          request,
          routes: [
            {
              id: "root",
              path: "/",
              middleware: [
                async () => {
                  let response = new Response("Access denied", {
                    status: 403,
                    statusText: "Forbidden",
                    headers: {
                      "Content-Type": "text/plain; charset=utf-8",
                      "Set-Cookie": "session=; Max-Age=0; Path=/",
                    },
                  });
                  if (behavior === "throw") {
                    throw response;
                  }
                  return response;
                },
              ],
              children: [
                {
                  id: "resource",
                  path: "resource",
                  loader() {
                    throw new Error("Resource loader should not be called");
                  },
                },
              ],
            },
          ],
          generateResponse() {
            throw new Error(
              "Resource response should not be encoded as Flight",
            );
          },
        });

        expect(serverResponse.headers.get("React-Router-Resource")).toBe(
          "true",
        );

        let response = await routeRSCServerRequest({
          request,
          serverResponse,
          createFromReadableStream() {
            throw new Error(
              "Resource response should not be decoded as Flight",
            );
          },
          renderHTML() {
            throw new Error("Resource response should not be rendered as HTML");
          },
        });

        expect(response).toBe(serverResponse);
        expect(response.status).toBe(403);
        expect(response.statusText).toBe("Forbidden");
        expect(response.headers.get("Content-Type")).toBe(
          "text/plain; charset=utf-8",
        );
        expect(response.headers.get("Set-Cookie")).toBe(
          "session=; Max-Age=0; Path=/",
        );
        expect(await response.text()).toBe("Access denied");
      },
    );

    test.each(["GET", "HEAD"])(
      "tags %s non-RSC middleware responses as React-Router-Resource",
      async (method) => {
        let generateResponseCalled = false;
        let response = await matchRSCServerRequest({
          createTemporaryReferenceSet: () => ({}),
          request: new Request("https://remix.run/docs/intro.md", { method }),
          routes: [
            {
              id: "root",
              path: "/",
              middleware: [
                async ({ request }, next) => {
                  let url = new URL(request.url);
                  if (url.pathname.endsWith(".md")) {
                    return new Response("# MARKDOWN_BODY", {
                      headers: {
                        "Content-Type": "text/markdown; charset=utf-8",
                      },
                    });
                  }
                  return next();
                },
              ],
              children: [
                {
                  id: "intro",
                  path: "docs/intro.md",
                  Component: () => null,
                },
              ],
            },
          ],
          generateResponse() {
            generateResponseCalled = true;
            return new Response(null);
          },
        });

        expect(generateResponseCalled).toBe(false);
        expect(response.headers.get("React-Router-Resource")).toBe("true");
        expect(response.headers.get("Content-Type")).toBe(
          "text/markdown; charset=utf-8",
        );
        expect(response.body === null).toBe(method === "HEAD");
        expect(await response.text()).toBe(
          method === "HEAD" ? "" : "# MARKDOWN_BODY",
        );
      },
    );

    describe("rsc-action-id header", () => {
      function route(method: string) {
        let serverResponse = new Response("Encoded Flight", {
          headers: {
            "Cache-Control": "public, max-age=300",
            "Content-Type": "text/x-component",
          },
        });
        return {
          serverResponse,
          result: routeRSCServerRequest({
            request: new Request("https://remix.run/pricing", {
              method,
              headers: { "rsc-action-id": "action-id" },
              body: method === "POST" ? "[]" : undefined,
            }),
            serverResponse,
            hydrate: false,
            createFromReadableStream: async () => ({ type: "render" }),
            renderHTML: () =>
              new Response("<html><body>Pricing</body></html>").body!,
          }),
        };
      }

      test.each(["GET", "HEAD"])(
        "renders HTML for %s document requests",
        async (method) => {
          let { serverResponse, result } = route(method);
          let response = await result;
          expect(response).not.toBe(serverResponse);
          expect(response.headers.get("Content-Type")).toBe(
            "text/html; charset=utf-8",
          );
          expect(await response.text()).toBe(
            "<html><body>Pricing</body></html>",
          );
        },
      );

      test("returns the RSC payload for Server Function calls", async () => {
        let { serverResponse, result } = route("POST");
        expect(await result).toBe(serverResponse);
      });
    });

    test("routeRSCServerRequest passes through tagged resource response without decoding as Flight", async () => {
      let serverResponse = new Response("# MARKDOWN_BODY", {
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "React-Router-Resource": "true",
        },
      });

      let createFromReadableStreamCalled = false;
      let result = await routeRSCServerRequest({
        request: new Request("https://remix.run/docs/intro.md"),
        serverResponse,
        createFromReadableStream() {
          createFromReadableStreamCalled = true;
          throw new Error("Should not decode as Flight");
        },
        renderHTML() {
          throw new Error("renderHTML should not be called");
        },
      });

      expect(createFromReadableStreamCalled).toBe(false);
      expect(result).toBe(serverResponse);
      expect(await result.text()).toBe("# MARKDOWN_BODY");
    });

    test("normal middleware calling next() generates standard RSC render response", async () => {
      let generateResponseCalled = false;
      let match: RSCMatch | undefined;
      let response = await matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        request: new Request("https://remix.run/docs/intro"),
        routes: [
          {
            id: "root",
            path: "/",
            middleware: [
              async ({ request }, next) => {
                let res = await next();
                return res;
              },
            ],
            children: [
              {
                id: "intro",
                path: "docs/intro",
                Component: () => null,
              },
            ],
          },
        ],
        generateResponse(nextMatch) {
          generateResponseCalled = true;
          match = nextMatch;
          return new Response(null, { status: nextMatch.statusCode });
        },
      });

      expect(generateResponseCalled).toBe(true);
      expect(response.headers.get("React-Router-Resource")).toBeNull();
      expect(match?.payload.type).toBe("render");
    });

    test("middleware short-circuit redirect returns redirect payload without resource header", async () => {
      let generateResponseCalled = false;
      let match: RSCMatch | undefined;
      let response = await matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        request: new Request("https://remix.run/protected"),
        routes: [
          {
            id: "root",
            path: "/",
            middleware: [
              async () => {
                return new Response(null, {
                  status: 302,
                  headers: { Location: "/login" },
                });
              },
            ],
            children: [
              {
                id: "protected",
                path: "protected",
                Component: () => null,
              },
            ],
          },
        ],
        generateResponse(nextMatch) {
          generateResponseCalled = true;
          match = nextMatch;
          return new Response(null, { status: nextMatch.statusCode });
        },
      });

      expect(generateResponseCalled).toBe(true);
      expect(response.headers.get("React-Router-Resource")).toBeNull();
      expect(match?.payload).toMatchObject({
        type: "redirect",
        location: "/login",
        status: 302,
      });
    });
  });

  describe("server function submissions", () => {
    function callServerFunction(
      url: string,
      requestType: "enhanced" | "form",
      middleware: MiddlewareFunction<Response>,
    ) {
      let serverFunction = jest.fn(async () => "result");
      let routes: RSCRouteConfigEntry[] = [
        {
          id: "root",
          path: "/",
          Component: () => null,
          ErrorBoundary: () => null,
          middleware: [middleware],
        },
      ];
      let request = new Request(url, {
        method: "POST",
        headers:
          requestType === "enhanced"
            ? { "rsc-action-id": "action-id" }
            : { "Content-Type": "application/x-www-form-urlencoded" },
        body: requestType === "enhanced" ? "[]" : "$ACTION_ID_action-id=",
      });
      let payload: RSCMatch["payload"] | undefined;
      let responsePromise = matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        decodeReply: async () => [],
        loadServerAction: async () => serverFunction,
        decodeAction: async () => serverFunction,
        request,
        routes,
        onError: () => {},
        generateResponse(match) {
          payload = match.payload;
          return new Response(null, { status: match.statusCode });
        },
      });
      return responsePromise.then((response) => ({
        response,
        payload,
        serverFunction,
      }));
    }

    describe.each(["enhanced", "form"] as const)("%s requests", (type) => {
      test.each([
        ["data()", () => data(null, { status: 400 }), 400],
        ["a Response", () => new Response(null, { status: 409 }), 409],
        ["an Error", () => new Error("Middleware error"), 500],
      ])(
        "renders the error when middleware throws %s before next()",
        async (_, getError, status) => {
          let { response, payload, serverFunction } = await callServerFunction(
            "https://remix.run/",
            type,
            () => {
              throw getError();
            },
          );
          expect(serverFunction).not.toHaveBeenCalled();
          expect(response.status).toBe(status);
          expect(payload).toMatchObject({ type: "render" });
        },
      );

      test("renders a 404 for an unmatched URL", async () => {
        let { response, serverFunction } = await callServerFunction(
          "https://remix.run/does-not-exist",
          type,
          (_, next) => next(),
        );
        expect(serverFunction).not.toHaveBeenCalled();
        expect(response.status).toBe(404);
      });

      test("runs the server function once when middleware throws after next()", async () => {
        let { response, serverFunction } = await callServerFunction(
          "https://remix.run/",
          type,
          async (_, next) => {
            await next();
            throw new Error("After next");
          },
        );
        expect(serverFunction).toHaveBeenCalledTimes(1);
        expect(response.status).toBe(500);
      });

      test("runs the server function once when middleware doesn't await next()", async () => {
        let { serverFunction } = await callServerFunction(
          "https://remix.run/",
          type,
          (_, next) => {
            next();
          },
        );
        expect(serverFunction).toHaveBeenCalledTimes(1);
      });
    });
  });

  test("switches to initial discovery above the pathname work limit", async () => {
    let routeDiscovery = Object.freeze({ mode: "lazy" } as const);
    let routes: RSCRouteConfigEntry[] = [
      {
        id: "root",
        path: "",
        Component: () => null,
        children: [
          { id: "other", path: "other" },
          { id: "splat", path: "*", Component: () => null },
        ],
      },
      { id: "sibling", path: "sibling", Component: () => null },
    ];

    async function getPayload(pathname: string) {
      let match: RSCMatch | undefined;
      let response = await matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        request: new Request(`https://remix.run${pathname}`),
        routes,
        routeDiscovery,
        generateResponse(nextMatch) {
          match = nextMatch;
          return new Response(null, { status: nextMatch.statusCode });
        },
      });
      expect(response.status).toBe(200);
      if (match?.payload.type !== "render") {
        throw new Error("Expected a render payload");
      }
      return match.payload;
    }

    let pathname = `/${Array.from({ length: 60 }, (_, i) => i % 10).join("/")}`;
    let payload = await getPayload(pathname);
    expect(payload.routeDiscovery.mode).toBe("lazy");
    expect(await payload.patches).toEqual([]);

    payload = await getPayload(`${pathname}.rsc`);
    expect(payload.routeDiscovery.mode).toBe("lazy");
    expect(await payload.patches).toEqual([]);

    pathname = `/${Array.from({ length: 70 }, (_, i) => i % 10).join("/")}`;
    payload = await getPayload(pathname);
    expect(payload.routeDiscovery.mode).toBe("initial");
    expect((await payload.patches).map((patch) => patch.id)).toEqual([
      "other",
      "sibling",
    ]);

    payload = await getPayload(`${pathname}.rsc`);
    expect(payload.routeDiscovery.mode).toBe("initial");
    expect((await payload.patches).map((patch) => patch.id)).toEqual([
      "other",
      "sibling",
    ]);
    expect(routeDiscovery.mode).toBe("lazy");
  });

  describe("routes below a middleware error", () => {
    async function render(
      path: string,
      throwFrom: "middleware" | "loader",
      renderElements = true,
    ) {
      let calls: string[] = [];
      let serverUI = (name: string) => ({
        Layout: ({ children }: { children?: React.ReactNode }) => {
          calls.push(`${name} layout`);
          return React.createElement(React.Fragment, null, children);
        },
        ErrorBoundary: () => {
          calls.push(`${name} error boundary`);
          return null;
        },
        HydrateFallback: () => {
          calls.push(`${name} hydrate fallback`);
          return null;
        },
      });
      let clientReference = <T extends object>(value: T) =>
        Object.assign(value, {
          $$typeof: Symbol.for("react.client.reference"),
        });
      let clientErrorBoundary = clientReference(() => null);
      let match: RSCMatch | undefined;
      await matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        request: new Request(`https://remix.run${path}`),
        onError() {},
        routes: [
          {
            id: "parent",
            path: "/parent",
            middleware: [
              () => {
                calls.push("parent middleware");
                if (throwFrom === "middleware") {
                  throw data("Forbidden", { status: 403 });
                }
              },
            ],
            Component: () => null,
            ErrorBoundary: () => {
              calls.push("parent error boundary");
              return null;
            },
            children: [
              {
                id: "child",
                path: "child",
                middleware: [
                  () => {
                    calls.push("child middleware");
                  },
                ],
                loader() {
                  calls.push("child loader");
                  if (throwFrom === "loader") {
                    throw new Error("Child loader error");
                  }
                  return null;
                },
                Component: () => null,
                ...serverUI("child"),
                children: [
                  {
                    id: "grandchild",
                    index: true,
                    Component: () => null,
                    ...serverUI("grandchild"),
                  },
                ],
              },
              {
                id: "client-child",
                path: "client-child",
                Component: () => null,
                ErrorBoundary: clientErrorBoundary,
              },
              {
                id: "server-layout-child",
                path: "server-layout-child",
                Component: () => null,
                Layout: serverUI("server-layout-child").Layout,
                ErrorBoundary: clientReference(() => null),
                HydrateFallback: clientReference(() => null),
              },
            ],
          },
        ],
        generateResponse(nextMatch) {
          match = nextMatch;
          return new Response(null, { status: nextMatch.statusCode });
        },
      });
      if (match?.payload.type !== "render") {
        throw new Error("Expected a render payload");
      }
      let matches = Object.fromEntries(
        match.payload.matches.map((m) => [m.id, m]),
      );
      // Render the server UI in the matches the way Flight would when
      // serializing them
      if (renderElements) {
        Object.values(matches).forEach((m) => {
          for (let element of [
            m.element,
            m.errorElement,
            m.hydrateFallbackElement,
          ]) {
            if (element) {
              renderToString(element);
            }
          }
        });
      }
      return { calls, matches };
    }

    test.each(["/parent/child", "/parent/child.rsc"])(
      "%s does not render server UI for routes whose middleware didn't run",
      async (path) => {
        let { calls, matches } = await render(path, "middleware");
        expect(calls).toEqual(["parent middleware", "parent error boundary"]);
        expect(matches.child.errorElement).toBeUndefined();
        expect(matches.child.hydrateFallbackElement).toBeUndefined();
        expect(matches.grandchild.errorElement).toBeUndefined();
      },
    );

    test.each(["/parent/client-child", "/parent/client-child.rsc"])(
      "%s keeps client error UI for routes whose middleware didn't run",
      async (path) => {
        // Client components don't run when Flight serializes the payload
        let { matches } = await render(path, "middleware", false);
        expect(matches["client-child"].errorElement).toBeDefined();
      },
    );

    test.each([
      "/parent/server-layout-child",
      "/parent/server-layout-child.rsc",
    ])(
      "%s omits client UI wrapped in a server Layout for routes whose middleware didn't run",
      async (path) => {
        let { calls, matches } = await render(path, "middleware");
        expect(calls).toEqual(["parent middleware", "parent error boundary"]);
        expect(matches["server-layout-child"].errorElement).toBeUndefined();
        expect(
          matches["server-layout-child"].hydrateFallbackElement,
        ).toBeUndefined();
      },
    );

    test("renders a route's server error UI when its middleware ran", async () => {
      let { calls } = await render("/parent/child", "loader");
      expect(calls).toEqual([
        "parent middleware",
        "child middleware",
        "child loader",
        "parent error boundary",
        "child layout",
        "child error boundary",
        "child layout",
        "child hydrate fallback",
      ]);
    });
  });

  describe("server ErrorBoundary errors", () => {
    async function getBoundaryError(
      routeOverrides: Partial<RSCRouteConfigEntry>,
      nodeEnv: string,
    ) {
      let originalNodeEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = nodeEnv;
      try {
        let reported: unknown[] = [];
        let match: RSCMatch | undefined;
        await matchRSCServerRequest({
          createTemporaryReferenceSet: () => ({}),
          request: new Request("https://remix.run/boom"),
          onError: (error) => reported.push(error),
          routes: [
            {
              id: "boom",
              path: "/boom",
              Component: () => null,
              ErrorBoundary: () => null,
              ...routeOverrides,
            } as RSCRouteConfigEntry,
          ],
          generateResponse(nextMatch) {
            match = nextMatch;
            return new Response(null, { status: nextMatch.statusCode });
          },
        });
        if (match?.payload.type !== "render") {
          throw new Error("Expected a render payload");
        }
        let errorElement = match.payload.matches[0].errorElement!;
        let boundary = errorElement.props as {
          children: React.ReactElement<{ error: unknown }>;
        };
        return { error: boundary.children.props.error, reported };
      } finally {
        process.env.NODE_ENV = originalNodeEnv;
      }
    }

    test.each([
      [
        "loader",
        (error: Error) => ({
          loader() {
            throw error;
          },
        }),
      ],
      [
        "middleware",
        (error: Error) => ({
          middleware: [
            () => {
              throw error;
            },
          ],
        }),
      ],
    ])("sanitizes %s errors in production", async (_, getRoute) => {
      let thrown = new Error("Sensitive server details");
      let { error, reported } = await getBoundaryError(
        getRoute(thrown),
        "production",
      );
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe("Unexpected Server Error");
      expect((error as Error).stack).toBeUndefined();
      expect(reported).toEqual([thrown]);
    });

    test("passes route error responses through in production", async () => {
      let { error } = await getBoundaryError(
        {
          loader() {
            throw data("Not Found", { status: 404, statusText: "Not Found" });
          },
        },
        "production",
      );
      expect(error).toMatchObject({
        status: 404,
        statusText: "Not Found",
        data: "Not Found",
      });
    });

    test("sanitizes the error inside internal error responses in production", async () => {
      let originalNodeEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = "production";
      try {
        let match: RSCMatch | undefined;
        await matchRSCServerRequest({
          createTemporaryReferenceSet: () => ({}),
          request: new Request("https://remix.run/does-not-exist"),
          onError() {},
          routes: [
            {
              id: "root",
              path: "/",
              Component: () => null,
              ErrorBoundary: () => null,
            },
          ],
          generateResponse(nextMatch) {
            match = nextMatch;
            return new Response(null, { status: nextMatch.statusCode });
          },
        });
        if (match?.payload.type !== "render") {
          throw new Error("Expected a render payload");
        }
        let errorElement = match.payload.matches[0].errorElement!;
        let boundary = errorElement.props as {
          children: React.ReactElement<{ error: { error?: Error } }>;
        };
        let { error } = boundary.children.props;
        expect(error).toMatchObject({ status: 404, internal: true });
        expect(error.error).toBeInstanceOf(Error);
        expect(error.error?.message).toBe("Unexpected Server Error");
        expect(error.error?.stack).toBeUndefined();
      } finally {
        process.env.NODE_ENV = originalNodeEnv;
      }
    });

    test.each(["development", "test"])(
      "passes the original error when NODE_ENV is %s",
      async (nodeEnv) => {
        let thrown = new Error("Sensitive server details");
        let { error } = await getBoundaryError(
          {
            loader() {
              throw thrown;
            },
          },
          nodeEnv,
        );
        expect(error).toBe(thrown);
      },
    );
  });

  describe("error reporting", () => {
    let consoleError: jest.SpyInstance;
    let abortController: AbortController;

    beforeEach(() => {
      consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
      abortController = new AbortController();
    });

    afterEach(() => {
      consoleError.mockRestore();
    });

    let routes: RSCRouteConfigEntry[] = [
      {
        id: "root",
        path: "/",
        Component: () => null,
        ErrorBoundary: () => null,
        children: [
          {
            id: "loader-error",
            path: "loader-error",
            Component: () => null,
            loader() {
              throw new Error("LOADER_ERROR");
            },
          },
          {
            id: "action-error",
            path: "action-error",
            Component: () => null,
            action() {
              throw new Error("ACTION_ERROR");
            },
          },
          {
            id: "middleware-error",
            path: "middleware-error",
            Component: () => null,
            middleware: [
              () => {
                throw new Error("MIDDLEWARE_ERROR");
              },
            ],
          },
          {
            id: "post-middleware-error",
            path: "post-middleware-error",
            Component: () => null,
            async action({ request }) {
              await request.formData();
              return null;
            },
            middleware: [
              async (_, next) => {
                await next();
                throw new Error("POST_MIDDLEWARE_ERROR");
              },
            ],
          },
          {
            id: "thrown-response",
            path: "thrown-response",
            Component: () => null,
            loader() {
              throw new Response("Nope", { status: 401 });
            },
          },
          {
            id: "aborted-resource",
            path: "aborted-resource",
            loader() {
              abortController.abort();
              throw new Error("ABORTED_ERROR");
            },
          },
        ],
      },
    ];

    function match(request: Request, onError?: (error: unknown) => void) {
      return matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        request,
        routes,
        onError,
        generateResponse(match) {
          return new Response(null, { status: match.statusCode });
        },
      });
    }

    test.each([
      ["loader", new Request("https://remix.run/loader-error"), "LOADER_ERROR"],
      [
        "action",
        new Request("https://remix.run/action-error", {
          method: "POST",
          body: new URLSearchParams({ a: "b" }),
        }),
        "ACTION_ERROR",
      ],
      [
        "middleware",
        new Request("https://remix.run/middleware-error"),
        "MIDDLEWARE_ERROR",
      ],
      [
        "post-form-action middleware",
        new Request("https://remix.run/post-middleware-error", {
          method: "POST",
          body: new URLSearchParams({ a: "b" }),
        }),
        "POST_MIDDLEWARE_ERROR",
      ],
    ])("calls onError with %s errors", async (_, request, message) => {
      let onError = jest.fn();
      let response = await match(request, onError);
      expect(response.status).toBe(500);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(new Error(message));
    });

    test("does not call onError with thrown responses", async () => {
      let onError = jest.fn();
      let response = await match(
        new Request("https://remix.run/thrown-response"),
        onError,
      );
      expect(response.status).toBe(401);
      expect(onError).not.toHaveBeenCalled();
    });

    test("logs errors with console.error when no onError is provided", async () => {
      await match(new Request("https://remix.run/loader-error"));
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(new Error("LOADER_ERROR"));
    });

    test("logs an RSC Data loader error once when SSR renders the default boundary", async () => {
      let error = new Error("LOADER_ERROR");
      let payload: RSCMatch["payload"] | undefined;
      let response = await matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        request: new Request("https://remix.run/"),
        routes: [
          {
            id: "root",
            path: "/",
            Component: () => null,
            loader() {
              throw error;
            },
          },
        ],
        generateResponse(match) {
          payload = match.payload;
          return new Response(null, { status: match.statusCode });
        },
      });
      expect(response.status).toBe(500);

      let decoded = Object.assign(Promise.resolve(payload!), {
        formState: Promise.resolve(undefined),
      });
      let stream = await renderToReadableStream(
        React.createElement(RSCStaticRouter, { getPayload: () => decoded }),
      );
      expect(await new Response(stream).text()).toContain(
        "Unexpected Application Error!",
      );
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(error);
    });

    test("does not render the server Component of an errored route without loader data", async () => {
      let routes: RSCRouteConfigEntry[] = [
        {
          id: "parent",
          path: "/",
          loader: () => "PARENT",
          Component: () => null,
          ErrorBoundary: () => null,
          children: [
            {
              id: "child",
              path: "child",
              loader() {
                throw new Response("Not Found", { status: 404 });
              },
              Component: () => null,
              ErrorBoundary: () => null,
            },
            {
              id: "child-without-boundary",
              path: "child-without-boundary",
              loader() {
                throw new Response("Not Found", { status: 404 });
              },
              Component: () => null,
            },
          ],
        },
        {
          id: "parent-without-loader",
          path: "/parent-without-loader",
          Component: () => null,
          ErrorBoundary: () => null,
          children: [
            {
              id: "parent-without-loader.child",
              path: "child",
              loader() {
                throw new Response("Not Found", { status: 404 });
              },
              Component: () => null,
            },
          ],
        },
      ];

      async function getMatches(url: string) {
        let payload: RSCMatch["payload"] | undefined;
        await matchRSCServerRequest({
          createTemporaryReferenceSet: () => ({}),
          request: new Request(url),
          routes,
          generateResponse(match) {
            payload = match.payload;
            return new Response(null, { status: match.statusCode });
          },
        });
        if (payload?.type !== "render") {
          throw new Error("Expected a render payload");
        }
        return Object.fromEntries(payload.matches.map((m) => [m.id, m]));
      }

      // Data requests keep a loader error on the route that threw
      let matches = await getMatches("https://remix.run/child.rsc");
      expect(matches.child.element).toBeNull();
      expect(matches.child.errorElement).toBeDefined();

      // A parent boundary keeps its element when its own loader succeeded
      matches = await getMatches("https://remix.run/child-without-boundary");
      expect(matches.parent.element).toBeTruthy();

      // A parent boundary without a loader has no `loaderData`, so the client
      // fetches its element on a later navigation instead
      matches = await getMatches(
        "https://remix.run/parent-without-loader/child",
      );
      expect(matches["parent-without-loader"].element).toBeNull();
      expect(matches["parent-without-loader"]._elementSkipped).toBe(true);
    });

    test("logs the underlying error for internal error responses", async () => {
      await match(new Request("https://remix.run/does-not-exist"));
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(
        new Error('No route matches URL "/does-not-exist"'),
      );
    });

    test("does not log errors for aborted requests", async () => {
      await match(
        new Request("https://remix.run/aborted-resource", {
          signal: abortController.signal,
        }),
      );
      expect(consoleError).not.toHaveBeenCalled();
    });
  });

  describe("errored routes without a loader", () => {
    let consoleError: jest.SpyInstance;

    beforeEach(() => {
      consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
      consoleError.mockRestore();
    });

    let middleware: RSCRouteConfigEntry["middleware"] = [
      async ({ params }, next) => {
        if (params.timing === "after") await next();
        throw new Error("MIDDLEWARE_ERROR");
      },
    ];
    let routes: RSCRouteConfigEntry[] = [
      {
        id: "root",
        path: "/",
        Component: () => null,
        children: [
          {
            id: "middleware-error",
            path: "middleware-error/:timing",
            middleware,
            Component: () => null,
            ErrorBoundary: () => null,
          },
          {
            id: "middleware-error-client-loader",
            path: "middleware-error-client-loader/:timing",
            middleware,
            clientLoader: () => null,
            Component: () => null,
            ErrorBoundary: () => null,
          },
          {
            id: "parent",
            path: "parent",
            Component: () => null,
            ErrorBoundary: () => null,
            children: [
              {
                id: "child",
                path: "child",
                loader() {
                  throw new Error("LOADER_ERROR");
                },
                Component: () => null,
              },
            ],
          },
        ],
      },
    ];

    async function getPayload(url: string) {
      let payload: RSCMatch["payload"] | undefined;
      await matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        request: new Request(url),
        routes,
        generateResponse(match) {
          payload = match.payload;
          return new Response(null, { status: match.statusCode });
        },
      });
      if (payload?.type !== "render") {
        throw new Error("Expected a render payload");
      }
      return {
        elements: Object.fromEntries(
          payload.matches.map((m) => [m.id, m.element]),
        ),
        skipped: payload.matches
          .filter((m) => m._elementSkipped)
          .map((m) => m.id),
        loaderData: payload.loaderData,
      };
    }

    test.each(["before", "after"])(
      "skips the Component when the route's middleware throws %s next()",
      async (timing) => {
        for (let url of [
          `https://remix.run/middleware-error/${timing}`,
          `https://remix.run/middleware-error/${timing}.rsc`,
        ]) {
          let { elements, skipped, loaderData } = await getPayload(url);
          expect(elements["middleware-error"]).toBeNull();
          expect(skipped).toEqual(["middleware-error"]);
          expect(loaderData).not.toHaveProperty("middleware-error");
          expect(elements.root).toBeTruthy();
        }

        // A `clientLoader` may recover from the error, so it keeps its element
        let { elements, skipped } = await getPayload(
          `https://remix.run/middleware-error-client-loader/${timing}`,
        );
        expect(elements["middleware-error-client-loader"]).toBeTruthy();
        expect(skipped).toEqual([]);
      },
    );

    test("skips the Component of a boundary that caught a descendant's error", async () => {
      let { elements, skipped } = await getPayload(
        "https://remix.run/parent/child",
      );
      expect(elements.parent).toBeNull();
      expect(skipped).toEqual(["parent"]);
      expect(elements.root).toBeTruthy();
    });
  });
});

async function matchManifestRequest(
  request: Request,
  routes: RSCRouteConfigEntry[],
  clientVersion?: string,
  options?: Pick<
    Parameters<typeof matchRSCServerRequest>[0],
    "basename" | "routeDiscovery"
  >,
) {
  let match: RSCMatch | undefined;
  let response = await matchRSCServerRequest({
    ...options,
    clientVersion,
    createTemporaryReferenceSet: () => ({}),
    request,
    routes,
    generateResponse(nextMatch) {
      match = nextMatch;
      return new Response(null, {
        status: nextMatch.statusCode,
        headers: nextMatch.headers,
      });
    },
  });

  return { response, match };
}
