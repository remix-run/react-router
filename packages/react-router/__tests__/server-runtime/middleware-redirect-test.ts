import { createRequestHandler } from "../../lib/server-runtime/server";
import { mockServerBuild } from "./utils";

function rawRedirect(location: string) {
  return new Response(null, { status: 302, headers: { Location: location } });
}

function createHandler(location: string, handleError = jest.fn()) {
  let middleware = [async () => rawRedirect(location)];
  let build = mockServerBuild(
    {
      root: { default: true },
      "routes/page": {
        parentId: "root",
        path: "page",
        default: true,
        middleware,
        loader: () => null,
        action: () => null,
      },
      // No default export, so requests are handled as a resource route
      "routes/resource": {
        parentId: "root",
        path: "resource",
        middleware,
        loader: () => null,
      },
    },
    { handleError },
  );
  return createRequestHandler(build);
}

// The location host differs from the request host, so these only leave the
// origin because of how the browser parses them.
const IMPLICIT_EXTERNAL_LOCATION = "///other.example/path";

describe("redirects returned from route middleware", () => {
  it.each([
    ["document", new Request("http://app.example/page")],
    ["single fetch loader", new Request("http://app.example/page.data")],
    [
      "single fetch action",
      new Request("http://app.example/page.data", {
        method: "POST",
        body: new URLSearchParams({ a: "1" }),
      }),
    ],
    ["resource route", new Request("http://app.example/resource")],
  ])(
    "responds with a 500 for an implicit external location on a %s request",
    async (_, request) => {
      let handleError = jest.fn();
      let response = await createHandler(
        IMPLICIT_EXTERNAL_LOCATION,
        handleError,
      )(request);

      expect(response.status).toBe(500);
      expect(response.headers.get("Location")).toBeNull();
      expect(handleError).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "External navigation is not allowed",
        }),
        expect.anything(),
      );
    },
  );

  it("redirects to an explicit external location on a document request", async () => {
    let handleError = jest.fn();
    let response = await createHandler(
      "https://other.example/elsewhere",
      handleError,
    )(new Request("http://app.example/page"));

    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      "https://other.example/elsewhere",
    );
    expect(handleError).not.toHaveBeenCalled();
  });
});
