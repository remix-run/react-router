/* eslint-disable jest/expect-expect */
import { RoutePatternDataRouteMatcher } from "../../lib/router/matcher-route-pattern";
import { V6RegExMatcher } from "../../lib/router/matcher";
import { flattenAndRankRoutes, matchRoutesImpl } from "../../lib/router/utils";
import type {
  DataRouteMatch,
  DataRouteObject,
  Params,
  RouteObject,
} from "../../lib/router/utils";

type MatchSummary = {
  routeIds: string[];
  params: Params;
};

function summarizeMatches(
  matches: DataRouteMatch[] | null,
): MatchSummary | null {
  if (matches == null) {
    return null;
  }

  return {
    routeIds: matches.map((match) => match.route.id),
    params: matches[0]?.params ?? {},
  };
}

describe("V6 regex and route-pattern matcher comparison", () => {
  it("does not retry a failed parent for each of its descendants", () => {
    let index = { index: true } as const;
    let routes: RouteObject[] = [
      {
        path: "projects",
        children: [
          index,
          {
            path: ":id",
            children: [{ path: "edit" }, { path: "settings" }, { index: true }],
          },
        ],
      },
    ];
    let branches = flattenAndRankRoutes(routes);
    // Count attempts on the non-terminal :id pattern, not its leaf matcher.
    let checks = jest.fn(RegExp.prototype.exec);
    for (let { routesMeta } of branches) {
      if (routesMeta.length > 2) {
        routesMeta[1].matcher!.exec = checks;
      }
    }

    let matches = matchRoutesImpl(routes, "/projects", "/", false, branches);
    expect(matches?.at(-1)?.route).toBe(index);
    expect(checks).toHaveBeenCalledTimes(1);
  });

  it("refreshes the regex match cost when replacing routes", () => {
    let matcher = new V6RegExMatcher("/");
    matcher.update([
      {
        id: "root",
        path: "/",
        children: [{ id: "layout", children: [{ id: "leaf", path: "leaf" }] }],
      },
    ]);
    expect(matcher.matchCost).toBe(4);

    matcher.update([{ id: "replacement", path: "/" }]);
    expect(matcher.matchCost).toBe(1);
    expect(matcher.match("/leaf")).toBeNull();
  });

  describe("shared behavior", () => {
    function assertSameBehavior(
      routes: DataRouteObject[],
      pathname: string,
      expected: MatchSummary | null,
      allowPartial = false,
    ) {
      let v6Regex = new V6RegExMatcher("/");
      let routePattern = new RoutePatternDataRouteMatcher("/");

      v6Regex.update(routes);
      routePattern.update(routes);

      expect(summarizeMatches(v6Regex.match(pathname, allowPartial))).toEqual(
        expected,
      );
      expect(
        summarizeMatches(routePattern.match(pathname, allowPartial)),
      ).toEqual(expected);
    }

    it("static segments rank above dynamic segments", () => {
      let routes: DataRouteObject[] = [
        { path: "/users/:id", id: "user" },
        { path: "/users/new", id: "new-user" },
      ];

      assertSameBehavior(routes, "/users/new", {
        routeIds: ["new-user"],
        params: {},
      });
    });

    it("dynamic segments rank above splats", () => {
      let routes: DataRouteObject[] = [
        { path: "/files/*", id: "files" },
        { path: "/files/:id", id: "file" },
      ];

      assertSameBehavior(routes, "/files/readme", {
        routeIds: ["file"],
        params: { id: "readme" },
      });
    });

    it("nested index routes match exact parent paths", () => {
      let routes: DataRouteObject[] = [
        {
          path: "/",
          id: "root",
          children: [
            {
              path: "projects",
              id: "projects",
              children: [
                { index: true, id: "projects-index" },
                { path: ":projectId", id: "project" },
              ],
            },
          ],
        },
      ];

      assertSameBehavior(routes, "/projects", {
        routeIds: ["root", "projects", "projects-index"],
        params: {},
      });
    });

    it("optional params bind from left to right", () => {
      let routes: DataRouteObject[] = [
        {
          path: "/archive/:year?/:month?",
          id: "archive",
        },
      ];

      assertSameBehavior(routes, "/archive/2024", {
        routeIds: ["archive"],
        params: { year: "2024" },
      });
    });

    it("matches leading optional segments", () => {
      let routes: DataRouteObject[] = [
        { path: "/:lang?", id: "home" },
        { path: "/:lang?/about", id: "about" },
      ];

      assertSameBehavior(routes, "/", { routeIds: ["home"], params: {} });
      assertSameBehavior(routes, "/en", {
        routeIds: ["home"],
        params: { lang: "en" },
      });
      assertSameBehavior(routes, "/about", {
        routeIds: ["about"],
        params: {},
      });
      assertSameBehavior(routes, "/en/about", {
        routeIds: ["about"],
        params: { lang: "en" },
      });
    });

    it("matches leading optional static segments", () => {
      let routes: DataRouteObject[] = [{ path: "/foo?/bar", id: "bar" }];

      assertSameBehavior(routes, "/bar", { routeIds: ["bar"], params: {} });
      assertSameBehavior(routes, "/foo/bar", { routeIds: ["bar"], params: {} });
    });

    it("matches multiple leading optional segments", () => {
      let routes: DataRouteObject[] = [{ path: "/:a?/:b?/c", id: "c" }];

      assertSameBehavior(routes, "/c", { routeIds: ["c"], params: {} });
      assertSameBehavior(routes, "/x/c", {
        routeIds: ["c"],
        params: { a: "x" },
      });
      assertSameBehavior(routes, "/x/y/c", {
        routeIds: ["c"],
        params: { a: "x", b: "y" },
      });
    });

    it("matches a leading optional segment before a splat", () => {
      let routes: DataRouteObject[] = [{ path: "/:lang?/*", id: "splat" }];

      assertSameBehavior(routes, "/", {
        routeIds: ["splat"],
        params: { "*": "" },
      });
      assertSameBehavior(routes, "/en/x", {
        routeIds: ["splat"],
        params: { lang: "en", "*": "x" },
      });
    });

    it("partially matches a leading optional segment with a trailing slash", () => {
      let routes: DataRouteObject[] = [{ path: "/:lang?/", id: "home" }];

      assertSameBehavior(
        routes,
        "/en/about",
        { routeIds: ["home"], params: { lang: "en" } },
        true,
      );
    });

    it("fills an optional parent through an index route before a dynamic child", () => {
      let routes: DataRouteObject[] = [
        {
          path: "/:lang?",
          id: "language",
          children: [
            { index: true, id: "home" },
            { path: ":slug", id: "page" },
          ],
        },
      ];

      assertSameBehavior(routes, "/about", {
        routeIds: ["language", "home"],
        params: { lang: "about" },
      });
    });

    it("retries a shared child under a different optional parent expansion", () => {
      let routes: DataRouteObject[] = [
        {
          path: "/:lang?",
          id: "language",
          children: [
            {
              path: "projects",
              id: "projects",
              children: [{ path: "edit", id: "edit" }],
            },
          ],
        },
      ];

      assertSameBehavior(routes, "/projects/edit", {
        routeIds: ["language", "projects", "edit"],
        params: {},
      });
    });

    it("preserves absolute children under optional parents", () => {
      let routes: DataRouteObject[] = [
        {
          path: "/:lang?",
          id: "language",
          children: [{ path: "/dashboard", id: "dashboard" }],
        },
      ];

      assertSameBehavior(routes, "/dashboard", {
        routeIds: ["language", "dashboard"],
        params: {},
      });
    });

    it("matching is case-insensitive and ignores trailing slashes", () => {
      let routes: DataRouteObject[] = [{ path: "/users/:id", id: "user" }];

      assertSameBehavior(routes, "/USERS/123/", {
        routeIds: ["user"],
        params: { id: "123" },
      });
    });

    it("encoded path params are decoded", () => {
      let routes: DataRouteObject[] = [{ path: "/view/:id", id: "view" }];

      assertSameBehavior(routes, "/view/%23intro", {
        routeIds: ["view"],
        params: { id: "#intro" },
      });
    });

    it("matches special characters literally in static segments", () => {
      let routes: DataRouteObject[] = [
        { path: "/docs/report(v1)+[final].json", id: "document" },
      ];

      assertSameBehavior(routes, "/docs/report(v1)+[final].json", {
        routeIds: ["document"],
        params: {},
      });
    });

    it("matches percent-encoded Unicode in static segments", () => {
      let routes: DataRouteObject[] = [
        { path: "/docs/café-✅", id: "unicode-document" },
      ];

      assertSameBehavior(routes, "/docs/caf%C3%A9-%E2%9C%85", {
        routeIds: ["unicode-document"],
        params: {},
      });
    });

    it("decodes percent-encoded Unicode and URL delimiters in params", () => {
      let routes: DataRouteObject[] = [{ path: "/search/:term", id: "search" }];

      assertSameBehavior(
        routes,
        "/search/React%20Router%20%E2%9C%85%23%25%26",
        {
          routeIds: ["search"],
          params: { term: "React Router ✅#%&" },
        },
      );
    });

    it("preserves percent-encoded slashes within path params", () => {
      let routes: DataRouteObject[] = [
        { path: "/files/:name/details", id: "file-details" },
      ];

      assertSameBehavior(routes, "/files/a%2Fb/details", {
        routeIds: ["file-details"],
        params: { name: "a/b" },
      });
    });
  });

  describe("intentional ranking differences", () => {
    it("uses positional specificity instead of aggregate segment scores", () => {
      let routes: DataRouteObject[] = [
        { path: "/products/*", id: "static-prefix" },
        {
          path: "/:first/:second/:third/:fourth",
          id: "all-dynamic",
        },
      ];

      let v6Regex = new V6RegExMatcher("/");
      let routePattern = new RoutePatternDataRouteMatcher("/");

      v6Regex.update(routes);
      routePattern.update(routes);

      expect(
        summarizeMatches(v6Regex.match("/products/one/two/three")),
      ).toEqual({
        routeIds: ["all-dynamic"],
        params: {
          first: "products",
          second: "one",
          third: "two",
          fourth: "three",
        },
      });
      expect(
        summarizeMatches(routePattern.match("/products/one/two/three")),
      ).toEqual({
        routeIds: ["static-prefix"],
        params: { "*": "one/two/three" },
      });
    });

    it("prefers a dynamic child over filling an optional parent", () => {
      let routes: DataRouteObject[] = [
        {
          path: "/:lang?",
          id: "language",
          children: [{ path: ":slug", id: "page" }],
        },
      ];

      let v6Regex = new V6RegExMatcher("/");
      let routePattern = new RoutePatternDataRouteMatcher("/");

      v6Regex.update(routes);
      routePattern.update(routes);

      expect(summarizeMatches(v6Regex.match("/about"))).toEqual({
        routeIds: ["language"],
        params: { lang: "about" },
      });
      expect(summarizeMatches(routePattern.match("/about"))).toEqual({
        routeIds: ["language", "page"],
        params: { slug: "about" },
      });
    });
  });
});
