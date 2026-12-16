import { createRequestHandler } from "../../lib/server-runtime/server";
import { mockServerBuild } from "./utils";

function rawRedirect(location: string) {
  return new Response(null, { status: 302, headers: { Location: location } });
}

function createHandler(location: string, handleError = jest.fn()) {
  let build = mockServerBuild(
    {
      root: { default: true },
      "routes/page": {
        parentId: "root",
        path: "page",
        default: true,
        middleware: [async () => rawRedirect(location)],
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
    ["document", "http://app.example/page"],
    ["single fetch", "http://app.example/page.data"],
  ])(
    "responds with a 500 for an implicit external location on a %s request",
    async (_, url) => {
      let handleError = jest.fn();
      let response = await createHandler(
        IMPLICIT_EXTERNAL_LOCATION,
        handleError,
      )(new Request(url));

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
