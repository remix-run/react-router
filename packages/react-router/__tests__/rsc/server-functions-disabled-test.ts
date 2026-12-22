import {
  matchRSCServerRequest,
  type RSCRouteConfigEntry,
} from "../../lib/rsc/server.rsc";

function createTestRequest(path: string, init?: RequestInit): Request {
  return new Request(`https://remix.run${path}`, {
    ...init,
    headers: {
      Origin: "https://remix.run",
      ...init?.headers,
    },
  });
}

describe("matchRSCServerRequest serverFunctions option", () => {
  test("refuses rsc-action-id mutation requests with 400 before middleware or decoding when serverFunctions is false", async () => {
    let middlewareCalled = false;
    let actionCalled = false;
    let decodeReply = jest.fn(async () => []);
    let loadServerAction = jest.fn(async () => () => {});
    let decodeAction = jest.fn(async () => async () => {});
    let decodeFormState = jest.fn(async () => undefined);
    let onError = jest.fn();

    let routes: RSCRouteConfigEntry[] = [
      {
        id: "root",
        path: "/",
        middleware: [
          async (_args, next) => {
            middlewareCalled = true;
            return next();
          },
        ],
        action: async () => {
          actionCalled = true;
          return { ok: true };
        },
        Component: () => null,
      },
    ];

    for (let method of ["POST", "PUT", "PATCH", "DELETE"]) {
      for (let actionId of ["mod#fn", ""]) {
        let response = await matchRSCServerRequest({
          createTemporaryReferenceSet: () => ({}),
          decodeReply,
          loadServerAction,
          decodeAction,
          decodeFormState,
          onError,
          serverFunctions: false,
          request: createTestRequest("/", {
            method,
            headers: { "rsc-action-id": actionId },
            body: "[]",
          }),
          routes,
          generateResponse(match) {
            return new Response(JSON.stringify(match.payload), {
              status: match.statusCode,
              headers: match.headers,
            });
          },
        });

        expect(response.status).toBe(400);
        expect(await response.text()).toBe("Bad Request");
        expect(response.headers.get("React-Router-Resource")).toBe("true");
      }
    }

    expect(middlewareCalled).toBe(false);
    expect(actionCalled).toBe(false);
    expect(decodeReply).not.toHaveBeenCalled();
    expect(loadServerAction).not.toHaveBeenCalled();
    expect(decodeAction).not.toHaveBeenCalled();
    expect(decodeFormState).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  test("refuses rsc-action-id requests to resource routes before running app code", async () => {
    let middleware = jest.fn(async (_args: unknown, next: Function) => next());
    let action = jest.fn(async () => new Response("ran"));

    let response = await matchRSCServerRequest({
      createTemporaryReferenceSet: () => ({}),
      serverFunctions: false,
      request: createTestRequest("/resource", {
        method: "POST",
        headers: { "rsc-action-id": "mod#fn" },
        body: "[]",
      }),
      routes: [
        {
          id: "resource",
          path: "/resource",
          middleware: [middleware as any],
          action,
        },
      ],
      generateResponse: () => new Response(),
    });

    expect(response.status).toBe(400);
    expect(middleware).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
  });

  test("ignores rsc-action-id header on GET and HEAD requests when serverFunctions is false", async () => {
    let routes: RSCRouteConfigEntry[] = [
      {
        id: "root",
        path: "/",
        loader: async () => ({ hello: "world" }),
        Component: () => null,
      },
    ];

    for (let method of ["GET", "HEAD"]) {
      let response = await matchRSCServerRequest({
        createTemporaryReferenceSet: () => ({}),
        serverFunctions: false,
        request: createTestRequest("/", {
          method,
          headers: { "rsc-action-id": "mod#fn" },
        }),
        routes,
        generateResponse(match) {
          return new Response(JSON.stringify(match.payload), {
            status: match.statusCode,
            headers: match.headers,
          });
        },
      });

      expect(response.status).toBe(200);
    }
  });

  test("skips decodeAction for $ACTION_* form POSTs and falls through to route action or 405 when serverFunctions is false", async () => {
    let decodeAction = jest.fn(async () => async () => {});
    let decodeFormState = jest.fn(async () => undefined);
    let routeActionReceived: string | null = null;

    let routes: RSCRouteConfigEntry[] = [
      {
        id: "root",
        path: "/",
        Component: () => null,
        children: [
          {
            id: "with-action",
            path: "with-action",
            action: async ({ request }) => {
              let formData = await request.formData();
              routeActionReceived = String(formData.get("name"));
              return { handledByRouteAction: true };
            },
            Component: () => null,
          },
          {
            id: "no-action",
            path: "no-action",
            Component: () => null,
          },
        ],
      },
    ];

    let formBody = new URLSearchParams({
      "$ACTION_ID_mod#fn": "",
      name: "alice",
    });

    // Route with an action receives the form POST normally
    let withActionRes = await matchRSCServerRequest({
      createTemporaryReferenceSet: () => ({}),
      decodeAction,
      decodeFormState,
      serverFunctions: false,
      request: createTestRequest("/with-action", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: formBody,
      }),
      routes,
      generateResponse(match) {
        return new Response(JSON.stringify(match.payload), {
          status: match.statusCode,
          headers: match.headers,
        });
      },
    });

    expect(withActionRes.status).toBe(200);
    expect(routeActionReceived).toBe("alice");
    let withActionPayload = await withActionRes.json();
    expect(withActionPayload.type).toBe("render");
    expect(withActionPayload.actionData).toEqual({
      "with-action": { handledByRouteAction: true },
    });

    // Route without an action returns 405 Method Not Allowed
    let noActionRes = await matchRSCServerRequest({
      createTemporaryReferenceSet: () => ({}),
      decodeAction,
      decodeFormState,
      onError: () => {},
      serverFunctions: false,
      request: createTestRequest("/no-action", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: formBody,
      }),
      routes,
      generateResponse(match) {
        return new Response(JSON.stringify(match.payload), {
          status: match.statusCode,
          headers: match.headers,
        });
      },
    });

    expect(noActionRes.status).toBe(405);
    expect(decodeAction).not.toHaveBeenCalled();
    expect(decodeFormState).not.toHaveBeenCalled();
  });

  test("preserves server function behavior by default (serverFunctions omitted / true)", async () => {
    let calledWith: unknown[] | undefined;
    let formActionCalled = false;
    let routes: RSCRouteConfigEntry[] = [
      {
        id: "root",
        path: "/",
        Component: () => null,
      },
    ];

    let enhancedRes = await matchRSCServerRequest({
      createTemporaryReferenceSet: () => ({}),
      decodeReply: async () => ["hello"],
      loadServerAction:
        async () =>
        async (...args: unknown[]) => {
          calledWith = args;
          return "ok";
        },
      request: createTestRequest("/", {
        method: "POST",
        headers: { "rsc-action-id": "mod#fn" },
        body: '["hello"]',
      }),
      routes,
      generateResponse(match) {
        return new Response(JSON.stringify({ type: match.payload.type }), {
          status: match.statusCode,
          headers: match.headers,
        });
      },
    });

    expect(enhancedRes.status).toBe(200);
    expect(calledWith).toEqual(["hello"]);
    expect(await enhancedRes.json()).toEqual({ type: "action" });

    let formRes = await matchRSCServerRequest({
      createTemporaryReferenceSet: () => ({}),
      decodeAction: async () => async () => {
        formActionCalled = true;
        return "done";
      },
      decodeFormState: async (result) => [result, "", "", 0] as any,
      request: createTestRequest("/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ "$ACTION_ID_mod#fn": "" }),
      }),
      routes,
      generateResponse(match) {
        return new Response(JSON.stringify({ type: match.payload.type }), {
          status: match.statusCode,
          headers: match.headers,
        });
      },
    });

    expect(formRes.status).toBe(200);
    expect(formActionCalled).toBe(true);
  });
});
