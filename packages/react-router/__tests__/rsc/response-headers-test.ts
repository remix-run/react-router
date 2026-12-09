import {
  getRequest,
  responseHeaders,
  responseStatus,
  matchRSCServerRequest,
  redirect,
  type RSCMatch,
  type RSCRouteConfigEntry,
} from "../../lib/rsc/server.rsc";
import { data } from "../../lib/router/utils";

async function handleRequest(
  request: Request,
  routes: RSCRouteConfigEntry[],
  {
    serverFunction,
    onGenerateResponse,
  }: {
    serverFunction?: () => unknown;
    onGenerateResponse?: () => void;
  } = {},
) {
  let match: RSCMatch | undefined;
  let response = await matchRSCServerRequest({
    createTemporaryReferenceSet: () => ({}),
    decodeReply: async () => [],
    loadServerAction: async () => serverFunction!,
    decodeAction: async () => async () => serverFunction!(),
    request,
    routes,
    generateResponse(nextMatch) {
      match = nextMatch;
      onGenerateResponse?.();
      return new Response("Encoded Flight", {
        status: nextMatch.statusCode,
        headers: nextMatch.headers,
      });
    },
  });
  return { response, match };
}

function serverFunctionRequest(requestType: "enhanced" | "form") {
  return new Request("https://remix.run/", {
    method: "POST",
    headers: {
      Origin: "https://remix.run",
      ...(requestType === "enhanced"
        ? { "rsc-action-id": "action-id" }
        : { "Content-Type": "application/x-www-form-urlencoded" }),
    },
    body: requestType === "enhanced" ? "[]" : "$ACTION_ID_action-id=",
  });
}

function middlewareRoutes(
  middleware: NonNullable<RSCRouteConfigEntry["middleware"]>,
): RSCRouteConfigEntry[] {
  return [
    {
      id: "root",
      path: "/",
      middleware,
      loader: () => null,
      Component: () => null,
      ErrorBoundary: () => null,
      children: [
        {
          id: "resource",
          path: "resource",
          loader: () => new Response("Resource"),
        },
      ],
    },
  ];
}

function stageHeaders() {
  responseHeaders().append("Set-Cookie", "staged=1");
  responseHeaders().set("Cache-Control", "staged");
}

let rootRoute: RSCRouteConfigEntry = {
  id: "root",
  path: "/",
  Component: () => null,
};

describe("unstable_responseHeaders and unstable_responseStatus", () => {
  test("throws outside of a request", () => {
    expect(() => responseHeaders()).toThrow(
      "unstable_responseHeaders() must be called from within a React Server render context",
    );
    expect(() => responseStatus(400)).toThrow(
      "unstable_responseStatus() must be called from within a React Server render context",
    );
  });

  describe.each(["enhanced", "form"] as const)(
    "%s server function requests",
    (requestType) => {
      test("adds headers and status without a redirect", async () => {
        let { response, match } = await handleRequest(
          serverFunctionRequest(requestType),
          [rootRoute],
          {
            serverFunction: async () => {
              responseHeaders().append("Set-Cookie", "a=b");
              responseHeaders().set("X-Test", "test");
              responseStatus(400);
            },
          },
        );

        expect(match?.payload.type).toBe(
          requestType === "enhanced" ? "action" : "render",
        );
        expect(response.headers.getSetCookie()).toEqual(["a=b"]);
        expect(response.headers.get("X-Test")).toBe("test");
        expect(response.status).toBe(400);
      });

      test("adds headers but not status to a redirect", async () => {
        let { response, match } = await handleRequest(
          serverFunctionRequest(requestType),
          [rootRoute],
          {
            serverFunction: async () => {
              responseHeaders().append("Set-Cookie", "a=b");
              responseHeaders().set("X-Test", "headers");
              responseStatus(400);
              throw redirect("/target", {
                headers: { "Set-Cookie": "c=d", "X-Test": "redirect" },
              });
            },
          },
        );

        expect(match?.payload).toMatchObject({
          type: "redirect",
          location: "/target",
          status: 302,
        });
        expect(response.status).toBe(202);
        expect(response.headers.getSetCookie()).toEqual(["c=d", "a=b"]);
        expect(response.headers.get("X-Test")).toBe("headers");
      });
    },
  );

  test("adds headers and status from middleware, loaders, and actions", async () => {
    let routes: RSCRouteConfigEntry[] = [
      {
        id: "root",
        path: "/",
        middleware: [
          async (_, next) => {
            responseHeaders().append("Set-Cookie", "middleware=1");
            return next();
          },
        ],
        action() {
          responseHeaders().append("Set-Cookie", "action=1");
          return null;
        },
        loader() {
          responseHeaders().append("Set-Cookie", "loader=1");
          responseStatus(404);
          return null;
        },
        Component: () => null,
      },
    ];

    let document = await handleRequest(
      new Request("https://remix.run/"),
      routes,
    );
    expect(document.response.status).toBe(404);
    expect(document.response.headers.getSetCookie()).toEqual([
      "middleware=1",
      "loader=1",
    ]);

    let submission = await handleRequest(
      new Request("https://remix.run/", {
        method: "POST",
        headers: { Origin: "https://remix.run" },
        body: new URLSearchParams({ a: "b" }),
      }),
      routes,
    );
    expect(submission.response.headers.getSetCookie()).toContain("action=1");
  });

  test("applies set, append, and delete in order on top of route headers", async () => {
    let { response } = await handleRequest(new Request("https://remix.run/"), [
      {
        id: "root",
        path: "/",
        headers: {
          "Set-Cookie": "route=1",
          "Cache-Control": "max-age=60",
          Vary: "Accept-Encoding",
          "X-Remove": "route",
        },
        loader() {
          responseHeaders().append("Set-Cookie", "loader=1");
          responseHeaders().append("Vary", "Cookie");
          responseHeaders().set("Cache-Control", "no-store");
          responseHeaders().delete("X-Remove");
          return null;
        },
        Component: () => null,
      },
    ]);

    expect(response.headers.getSetCookie()).toEqual(["route=1", "loader=1"]);
    expect(response.headers.get("Vary")).toBe("Accept-Encoding, Cookie");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.has("X-Remove")).toBe(false);
  });

  test.each([
    ["X-Test", "delete", "b"],
    ["X-Test", "set", "b, c"],
    // `set` and `delete` on Set-Cookie only affect staged cookies
    ["Set-Cookie", "delete", ["route=1", "b"]],
    ["Set-Cookie", "set", ["route=1", "b", "c"]],
  ] as const)(
    "applies repeated append and %s calls on %s in order",
    async (name, operation, expected) => {
      let { response } = await handleRequest(
        new Request("https://remix.run/"),
        [
          {
            id: "root",
            path: "/",
            headers: { [name]: name === "Set-Cookie" ? "route=1" : "route" },
            loader() {
              let headers = responseHeaders();
              headers.append(name, "a");
              if (operation === "delete") {
                headers.delete(name);
                headers.append(name, "b");
              } else {
                headers.set(name, "b");
                headers.append(name, "c");
              }
              return null;
            },
            Component: () => null,
          },
        ],
      );

      expect(
        name === "Set-Cookie"
          ? response.headers.getSetCookie()
          : response.headers.get(name),
      ).toEqual(expected);
    },
  );

  test("error statuses win over the response status", async () => {
    let routes: RSCRouteConfigEntry[] = [
      {
        id: "root",
        path: "/",
        middleware: [
          async (_, next) => {
            responseStatus(200);
            return next();
          },
        ],
        loader() {
          responseStatus(201);
          return null;
        },
        Component: () => null,
        ErrorBoundary: () => null,
        children: [
          {
            id: "crash",
            path: "crash",
            loader() {
              throw new Error("Crash");
            },
            Component: () => null,
          },
          {
            id: "not-found",
            path: "not-found",
            loader() {
              throw new Response("Not found", { status: 404 });
            },
            Component: () => null,
          },
          {
            id: "resource-crash",
            path: "resource-crash",
            loader() {
              responseStatus(201);
              throw new Error("Crash");
            },
          },
          {
            id: "resource-not-found",
            path: "resource-not-found",
            loader() {
              responseStatus(201);
              throw new Response("Not found", {
                status: 404,
                statusText: "Not Found",
              });
            },
          },
        ],
      },
    ];
    let onError = jest.spyOn(console, "error").mockImplementation(() => {});

    let statuses: [string, number, string][] = [];
    for (let path of [
      "/crash",
      "/not-found",
      "/resource-crash",
      "/resource-not-found",
    ]) {
      let { response } = await handleRequest(
        new Request(`https://remix.run${path}`),
        routes,
      );
      statuses.push([path, response.status, response.statusText]);
    }
    onError.mockRestore();

    expect(statuses).toEqual([
      ["/crash", 500, ""],
      ["/not-found", 404, ""],
      ["/resource-crash", 500, ""],
      ["/resource-not-found", 404, "Not Found"],
    ]);
  });

  test("adds headers and status to resource routes", async () => {
    let routes: RSCRouteConfigEntry[] = [
      {
        id: "root",
        path: "/",
        middleware: [
          async (_, next) => {
            responseHeaders().append("Set-Cookie", "middleware=1");
            return next();
          },
        ],
        Component: () => null,
        children: [
          {
            id: "api",
            path: "api",
            loader() {
              responseStatus(201);
              return Response.json({ method: getRequest().method });
            },
          },
          {
            id: "api-status-text",
            path: "api-status-text",
            loader() {
              responseStatus(201);
              return new Response("Created", {
                status: 201,
                statusText: "Created",
              });
            },
          },
          {
            id: "api-error",
            path: "api-error",
            loader() {
              responseHeaders().append("Set-Cookie", "loader=1");
              throw new Response("Not found", { status: 404 });
            },
          },
        ],
      },
    ];

    let { response } = await handleRequest(
      new Request("https://remix.run/api"),
      routes,
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ method: "GET" });
    expect(response.headers.getSetCookie()).toEqual(["middleware=1"]);

    let { response: statusTextResponse } = await handleRequest(
      new Request("https://remix.run/api-status-text"),
      routes,
    );
    expect(statusTextResponse.status).toBe(201);
    expect(statusTextResponse.statusText).toBe("Created");

    let { response: errorResponse } = await handleRequest(
      new Request("https://remix.run/api-error"),
      routes,
    );
    expect(errorResponse.status).toBe(404);
    expect(errorResponse.headers.getSetCookie()).toEqual([
      "middleware=1",
      "loader=1",
    ]);
  });

  test.each(["/", "/resource"])(
    "middleware sees the staged headers and status on the response from next() at %s",
    async (path) => {
      let seen: unknown[] = [];
      let { response } = await handleRequest(
        new Request(`https://remix.run${path}`),
        middlewareRoutes([
          async (_, next) => {
            let response = await next();
            seen = [
              response.status,
              response.headers.getSetCookie(),
              response.headers.get("Cache-Control"),
            ];
            response.headers.set("Cache-Control", "outer");
          },
          async (_, next) => {
            stageHeaders();
            responseStatus(201);
            return next();
          },
        ]),
      );

      expect(seen).toEqual([201, ["staged=1"], "staged"]);
      expect(response.status).toBe(201);
      expect(response.headers.getSetCookie()).toEqual(["staged=1"]);
      expect(response.headers.get("Cache-Control")).toBe("outer");
    },
  );

  test.each([
    ["returns", "a Response", "before", "/"],
    ["returns", "a Response", "after", "/"],
    ["returns", "a Response", "before", "/resource"],
    ["returns", "a Response", "after", "/resource"],
    ["returns", "data()", "before", "/resource"],
    ["throws", "a redirect", "before", "/"],
    ["throws", "a redirect", "after", "/"],
    ["throws", "a Response", "before", "/resource"],
    ["throws", "data()", "after", "/resource"],
  ] as const)(
    "doesn't add headers or status when middleware %s %s %s next() at %s",
    async (behavior, value, timing, path) => {
      let seen: Response | undefined;
      let { response } = await handleRequest(
        new Request(`https://remix.run${path}`),
        middlewareRoutes([
          async (_, next) => {
            // An outer middleware doesn't see them on the inner one's response
            seen = await next();
          },
          async (_, next) => {
            stageHeaders();
            responseStatus(201);
            if (timing === "after") await next();
            let result =
              value === "a redirect"
                ? redirect("/login")
                : value === "data()"
                  ? data("Forbidden", { status: 403 })
                  : new Response("Forbidden", { status: 403 });
            if (behavior === "throws") throw result;
            return result;
          },
        ]),
      );

      expect(seen).toBeDefined();
      expect(seen?.headers.getSetCookie()).toEqual([]);
      expect(response.status).toBe(
        value === "a redirect" ? (path === "/" ? 202 : 302) : 403,
      );
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(response.headers.get("Cache-Control")).toBeNull();
    },
  );

  test.each(["/", "/resource"])(
    "middleware can forward the headers from next() to its own response at %s",
    async (path) => {
      let { response } = await handleRequest(
        new Request(`https://remix.run${path}`),
        middlewareRoutes([
          async (_, next) => {
            stageHeaders();
            let response = await next();
            throw redirect("/login", { headers: response.headers });
          },
        ]),
      );

      expect(response.status).toBe(path === "/" ? 202 : 302);
      expect(response.headers.getSetCookie()).toEqual(["staged=1"]);
    },
  );

  test.each([
    ["an Error", "before", "/"],
    ["an Error", "after", "/"],
    ["an Error", "before", "/resource"],
    ["an Error", "after", "/resource"],
    // A UI route renders these with its ErrorBoundary
    ["data()", "before", "/"],
    ["a Response", "after", "/"],
  ] as const)(
    "adds headers but not status to the error React Router renders when middleware throws %s %s next() at %s",
    async (value, timing, path) => {
      let onError = jest.spyOn(console, "error").mockImplementation(() => {});
      let { response } = await handleRequest(
        new Request(`https://remix.run${path}`),
        middlewareRoutes([
          async (_, next) => {
            stageHeaders();
            responseStatus(201);
            if (timing === "after") {
              // The error response gets the staged headers, not these changes
              let response = await next();
              response.headers.set("Cache-Control", "changed");
            }
            throw value === "an Error"
              ? new Error("Oops")
              : value === "data()"
                ? data("Forbidden", { status: 403 })
                : new Response("Forbidden", { status: 403 });
          },
        ]),
      );
      onError.mockRestore();

      expect(response.status).toBe(value === "an Error" ? 500 : 403);
      expect(await response.text()).toBe(
        path === "/" ? "Encoded Flight" : "Internal Server Error",
      );
      expect(response.headers.getSetCookie()).toEqual(["staged=1"]);
      expect(response.headers.get("Cache-Control")).toBe("staged");
    },
  );

  test("keeps a middleware's Flight response with immutable headers", async () => {
    let { response } = await handleRequest(
      new Request("https://remix.run/"),
      middlewareRoutes([
        async () => {
          stageHeaders();
          let response = await fetch("data:text/x-component,Cached%20Flight");
          expect(() => response.headers.set("X-Test", "test")).toThrow();
          return response;
        },
      ]),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/x-component");
    expect(response.headers.get("X-Remix-Response")).toBe("yes");
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await response.text()).toBe("Cached Flight");
  });

  test.each(["/", "/resource"])(
    "doesn't change a response middleware reuses across requests at %s",
    async (path) => {
      let shared = new Response(null, { status: 403 });
      let routes = middlewareRoutes([
        () => {
          stageHeaders();
          return shared;
        },
      ]);

      for (let i = 0; i < 2; i++) {
        let { response } = await handleRequest(
          new Request(`https://remix.run${path}`),
          routes,
        );
        expect(response.status).toBe(403);
        expect(response.headers.getSetCookie()).toEqual([]);
      }
      expect(shared.headers.getSetCookie()).toEqual([]);
    },
  );

  test("rejects headers and statuses React Router manages", async () => {
    let errors: string[] = [];
    await handleRequest(new Request("https://remix.run/"), [
      {
        id: "root",
        path: "/",
        loader() {
          for (let name of [
            "Content-Length",
            "location",
            "X-Remix-Response",
            "Content-Encoding",
            "Transfer-Encoding",
          ]) {
            try {
              responseHeaders().set(name, "1");
            } catch (error) {
              errors.push(String(error));
            }
          }
          for (let status of [302, 99, 600, 200.5, 204, 205, 304]) {
            try {
              responseStatus(status);
            } catch (error) {
              errors.push(String(error));
            }
          }
          return null;
        },
        Component: () => null,
      },
    ]);

    expect(errors).toEqual([
      expect.stringContaining(`The "Content-Length" header is managed`),
      expect.stringContaining(`The "location" header is managed`),
      expect.stringContaining(`The "X-Remix-Response" header is managed`),
      expect.stringContaining(`The "Content-Encoding" header is managed`),
      expect.stringContaining(`The "Transfer-Encoding" header is managed`),
      expect.stringContaining("Invalid status 302"),
      expect.stringContaining("Invalid status 99"),
      expect.stringContaining("Invalid status 600"),
      expect.stringContaining("Invalid status 200.5"),
      expect.stringContaining("Invalid status 204"),
      expect.stringContaining("Invalid status 205"),
      expect.stringContaining("Invalid status 304"),
    ]);
    expect(errors[0]).toContain("with unstable_responseHeaders()");
    expect(errors[5]).toContain("passed to unstable_responseStatus()");
  });

  test("throws once the response has been created", async () => {
    let errors: unknown[] = [];
    let lateWrite: Promise<unknown> | undefined;

    await handleRequest(
      new Request("https://remix.run/"),
      [
        {
          id: "root",
          path: "/",
          middleware: [
            async (_, next) => {
              let response = await next();
              for (let fn of [
                () => responseHeaders(),
                () => responseStatus(500),
              ]) {
                try {
                  fn();
                } catch (error) {
                  errors.push(error);
                }
              }
              return response;
            },
          ],
          loader() {
            let savedHeaders = responseHeaders();
            lateWrite = new Promise((resolve) => setTimeout(resolve, 5)).then(
              () => savedHeaders.set("X-Late", "1"),
            );
            lateWrite.catch(() => {});
            return null;
          },
          Component: () => null,
        },
      ],
      {
        // Server components render while the response body streams
        onGenerateResponse() {
          try {
            responseHeaders();
          } catch (error) {
            errors.push(error);
          }
        },
      },
    );
    await lateWrite?.catch((error) => errors.push(error));

    expect(errors.map(String)).toEqual(
      Array(4).fill(
        expect.stringContaining(
          "can't be changed after the response has been created",
        ),
      ),
    );
  });

  test.each(["/", "/resource"])(
    "throws once middleware returns its own response at %s",
    async (path) => {
      let savedHeaders: Headers | undefined;
      await handleRequest(
        new Request(`https://remix.run${path}`),
        middlewareRoutes([
          () => {
            savedHeaders = responseHeaders();
            return new Response("Middleware");
          },
        ]),
      );

      expect(() => savedHeaders!.set("X-Late", "1")).toThrow(
        "can't be changed after the response has been created",
      );
    },
  );

  test("throws after next() in resource route middleware", async () => {
    let errors: unknown[] = [];
    let { response } = await handleRequest(
      new Request("https://remix.run/resource"),
      [
        {
          id: "root",
          path: "/",
          middleware: [
            async (_, next) => {
              let response = await next();
              for (let fn of [
                () => responseHeaders().set("X-Late", "1"),
                () => responseStatus(500),
              ]) {
                try {
                  fn();
                } catch (error) {
                  errors.push(error);
                }
              }
              return response;
            },
          ],
          Component: () => null,
          children: [
            {
              id: "resource",
              path: "resource",
              loader() {
                responseStatus(201);
                return new Response("Resource");
              },
            },
          ],
        },
      ],
    );

    expect(response.status).toBe(201);
    expect(response.headers.has("X-Late")).toBe(false);
    expect(errors.map(String)).toEqual(
      Array(2).fill(
        expect.stringContaining(
          "can't be changed after the response has been created",
        ),
      ),
    );
  });

  test("works with another copy of React Router sharing the request storage", async () => {
    let otherCopy: typeof import("../../lib/rsc/server.rsc");
    await jest.isolateModulesAsync(async () => {
      otherCopy = await import("../../lib/rsc/server.rsc");
    });

    let { response } = await handleRequest(new Request("https://remix.run/"), [
      {
        id: "root",
        path: "/",
        loader() {
          otherCopy.responseHeaders().set("X-Test", "other-copy");
          otherCopy.responseStatus(201);
          return null;
        },
        Component: () => null,
      },
    ]);

    expect(response.status).toBe(201);
    expect(response.headers.get("X-Test")).toBe("other-copy");
  });
});
