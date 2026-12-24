import {
  decodeViaTurboStream,
  SingleFetchRedirectSymbol,
} from "../../lib/dom/ssr/single-fetch";
import { redirect } from "../../lib/router/utils";
import { createRequestHandler } from "../../lib/server-runtime/server";
import { mockServerBuild } from "./utils";

async function getSingleFetchRedirect(
  basename: string,
  location: string,
  method: "GET" | "POST",
) {
  let handler = createRequestHandler(
    mockServerBuild(
      {
        root: { default: true },
        "routes/page": {
          parentId: "root",
          path: "page",
          default: true,
          loader: () => redirect(location),
          action: () => redirect(location),
        },
      },
      { basename },
    ),
  );
  let url = `http://app.example${basename.replace(/\/$/, "")}/page.data`;
  let response = await handler(new Request(url, { method }));
  let { value } = await decodeViaTurboStream(response.body!, globalThis);
  let result = value as any;
  return method === "GET" ? result[SingleFetchRedirectSymbol] : result;
}

// The client prepends the basename to the redirect it receives, so the server
// must always strip it from the normalized `Location`.
describe("single fetch redirects with a basename", () => {
  describe.each(["GET", "POST"] as const)("%s", (method) => {
    it.each([
      ["/base", "/", "/"],
      ["/base", "/?q=1", "/?q=1"],
      ["/base", "/#hash", "/#hash"],
      ["/base", "/?q=1#hash", "/?q=1#hash"],
      ["/base", "/target?q=/a#hash", "/target?q=/a#hash"],
      ["/base/", "/?q=1", "/?q=1"],
      ["/", "/?q=1", "/?q=1"],
      [
        "/base",
        "https://other.example/base?q=1",
        "https://other.example/base?q=1",
      ],
    ])("basename %j strips %j to %j", async (basename, location, expected) => {
      let result = await getSingleFetchRedirect(basename, location, method);
      expect(result.redirect).toBe(expected);
    });
  });
});
