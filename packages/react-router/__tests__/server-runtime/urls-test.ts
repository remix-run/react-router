/**
 * @jest-environment node
 */

import { type StaticHandlerContext } from "react-router";

import { createRequestHandler } from "../../lib/server-runtime/server";
import { ServerMode } from "../../lib/server-runtime/mode";
import { getNormalizedPath } from "../../lib/server-runtime/urls";
import { mockServerBuild } from "./utils";

let baseUrl = "http://test.com";

describe("getNormalizedPath", () => {
  it("strips the .data suffix", () => {
    expect(getNormalizedPath(new Request(`${baseUrl}/about.data`))).toEqual({
      pathname: "/about",
      search: "",
      hash: "",
    });
  });

  it("strips the _.data suffix from a trailing slash URL", () => {
    expect(getNormalizedPath(new Request(`${baseUrl}/about/_.data`))).toEqual({
      pathname: "/about/",
      search: "",
      hash: "",
    });
  });

  it("strips the _routes param", () => {
    expect(
      getNormalizedPath(new Request(`${baseUrl}/about.data?_routes=root`)),
    ).toEqual({ pathname: "/about", search: "", hash: "" });
  });

  it("keeps the rest of the query untouched when stripping _routes", () => {
    expect(
      getNormalizedPath(
        new Request(`${baseUrl}/login.data?redirectTo=/dashboard&_routes=root`),
      ).search,
    ).toBe("?redirectTo=/dashboard");
  });

  it("keeps the original search encoding", () => {
    let search = (url: string) =>
      getNormalizedPath(new Request(`${baseUrl}${url}`)).search;

    expect(search("/login?redirectTo=/dashboard")).toBe(
      "?redirectTo=/dashboard",
    );
    expect(search("/search?q=hello%20world")).toBe("?q=hello%20world");
    expect(search("/search?filter=a,b,c")).toBe("?filter=a,b,c");
    expect(search("/search?at=12:30")).toBe("?at=12:30");
    expect(search("/search?flag")).toBe("?flag");
  });
});

describe("document requests", () => {
  it("renders with the original search encoding in the location", async () => {
    let build = mockServerBuild({
      root: {
        default: {},
        loader: () => "root",
      },
    });
    let handler = createRequestHandler(build, ServerMode.Test);

    await handler(new Request(`${baseUrl}/?redirectTo=/dashboard`));

    let calls = build.entry.module.default.mock.calls;
    expect(calls.length).toBe(1);
    let context = calls[0][3].staticHandlerContext as StaticHandlerContext;
    expect(context.location.search).toBe("?redirectTo=/dashboard");
  });
});
