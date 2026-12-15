/* eslint-disable jest/expect-expect */
import { RoutePatternDataRouteMatcher } from "../../lib/router/matcher-route-pattern";
import { V6RegExMatcher } from "../../lib/router/matcher";
import type {
  DataRouteMatch,
  DataRouteObject,
  Params,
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

  it("orders equally specific variants of one route without comparing their positions", () => {
    // 924 variants match six segments, all equally specific
    let path = Array.from({ length: 12 }, (_, i) => `:p${i}?`).join("/");
    let matcher = new RoutePatternDataRouteMatcher("/");
    let branches = matcher.update([{ path, id: "params" }]);
    let reads = 0;
    for (let meta of branches.flatMap((branch) => branch.routesMeta)) {
      let { childrenIndex } = meta;
      Object.defineProperty(meta, "childrenIndex", {
        get: () => (reads++, childrenIndex),
      });
    }

    expect(summarizeMatches(matcher.match("/a/b/c/d/e/f"))).toEqual({
      routeIds: ["params"],
      params: { p0: "a", p1: "b", p2: "c", p3: "d", p4: "e", p5: "f" },
    });
    // Reading every discovery candidate orders all of them
    expect(
      Array.from(matcher.matchDiscoveryCandidates("/a/b/c/d/e/f")).length,
    ).toBeGreaterThan(1000);
    expect(reads).toBe(0);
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

      expect(
        summarizeMatches(v6Regex.match(pathname, allowPartial)),
      ).toStrictEqual(expected);
      expect(
        summarizeMatches(routePattern.match(pathname, allowPartial)),
      ).toStrictEqual(expected);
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
      assertSameBehavior(routes, "/about", {
        routeIds: ["about"],
        params: {},
      });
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

    it("treats a trailing `*` after text as a splat", () => {
      let routes: DataRouteObject[] = [{ path: "/files*", id: "files" }];

      assertSameBehavior(routes, "/files/a/b", {
        routeIds: ["files"],
        params: { "*": "a/b" },
      });
    });

    it("fills an optional parent before a dynamic child", () => {
      let routes: DataRouteObject[] = [
        {
          path: "/:lang?",
          id: "language",
          children: [{ path: ":slug", id: "page" }],
        },
      ];

      assertSameBehavior(routes, "/about", {
        routeIds: ["language"],
        params: { lang: "about" },
      });
      assertSameBehavior(routes, "/en/about", {
        routeIds: ["language", "page"],
        params: { lang: "en", slug: "about" },
      });
    });

    it("matches a later optional segment without an earlier one", () => {
      let routes: DataRouteObject[] = [{ path: "/x/a?/:p?", id: "x" }];

      assertSameBehavior(routes, "/x/b", {
        routeIds: ["x"],
        params: { p: "b" },
      });
      assertSameBehavior(routes, "/x/a", { routeIds: ["x"], params: {} });
      assertSameBehavior(routes, "/x/a/b", {
        routeIds: ["x"],
        params: { p: "b" },
      });
    });

    it("drops absolute child variants that don't extend an optional parent", () => {
      let routes: DataRouteObject[] = [
        {
          path: "/a?/b",
          id: "parent",
          children: [
            { id: "layout", children: [{ path: "/a?/b", id: "child" }] },
          ],
        },
      ];

      assertSameBehavior(routes, "/b", { routeIds: ["parent"], params: {} });
    });

    it("checks absolute children against a parent path with a trailing slash", () => {
      let routes: DataRouteObject[] = [
        {
          path: "/a/",
          id: "parent",
          children: [{ path: "/a/b?", id: "child" }],
        },
      ];

      assertSameBehavior(routes, "/a", { routeIds: ["parent"], params: {} });
    });

    it("matches an index route under an optional splat parent for an empty splat", () => {
      let routes: DataRouteObject[] = [
        {
          path: "/:p?/*",
          id: "files",
          children: [{ index: true, id: "index" }],
        },
      ];

      assertSameBehavior(routes, "/x", {
        routeIds: ["files", "index"],
        params: { p: "x", "*": "" },
      });
      assertSameBehavior(routes, "/x/y", {
        routeIds: ["files"],
        params: { p: "x", "*": "y" },
      });
      assertSameBehavior(routes, "/x//", {
        routeIds: ["files", "index"],
        params: { p: "x", "*": "/" },
      });
      // The splat still ranks below a route without one
      assertSameBehavior(
        [
          ...routes,
          { path: ":q", id: "q", children: [{ index: true, id: "q-index" }] },
        ],
        "/x",
        { routeIds: ["q", "q-index"], params: { q: "x" } },
      );
    });

    it("matches an optional param before a suffix", () => {
      let routes: DataRouteObject[] = [
        { path: "/sitemap/:lang?.xml", id: "sitemap" },
      ];

      assertSameBehavior(routes, "/sitemap/en.xml", {
        routeIds: ["sitemap"],
        params: { lang: "en" },
      });
      assertSameBehavior(routes, "/sitemap/.xml", {
        routeIds: ["sitemap"],
        params: { lang: undefined },
      });
      assertSameBehavior(
        [...routes, { path: "/sitemap/.xml", id: "literal" }],
        "/sitemap/.xml",
        { routeIds: ["literal"], params: {} },
      );
    });

    it("keeps param names route-pattern can't express", () => {
      assertSameBehavior(
        [{ path: "/files/:user-id?", id: "files" }],
        "/files/some-id",
        { routeIds: ["files"], params: { "user-id": "some-id" } },
      );
      assertSameBehavior(
        [{ path: "/files/:__rr_partial", id: "files" }],
        "/files/x",
        { routeIds: ["files"], params: { __rr_partial: "x" } },
      );
    });

    it("prefers an index route over an equally specific sibling", () => {
      let routes: DataRouteObject[] = [
        { path: "foo", id: "foo" },
        {
          path: ":lang?/foo",
          id: "language",
          children: [{ index: true, id: "index" }],
        },
      ];

      assertSameBehavior(routes, "/foo", {
        routeIds: ["language", "index"],
        params: {},
      });
      assertSameBehavior(
        [routes[0], { ...routes[1], children: [{ path: "", id: "empty" }] }],
        "/foo",
        { routeIds: ["language", "empty"], params: {} },
      );
    });

    it("prefers the earlier sibling over an equally specific optional variant", () => {
      assertSameBehavior(
        [
          {
            path: ":p?",
            id: "parent",
            children: [
              { path: ":a/:b", id: "ab" },
              { path: ":c", id: "c" },
            ],
          },
        ],
        "/x/y",
        { routeIds: ["parent", "ab"], params: { a: "x", b: "y" } },
      );
      // The sibling under a pathless layout is filled after `:c` fills `:p`
      assertSameBehavior(
        [
          {
            path: ":p?",
            id: "parent",
            children: [
              { id: "layout", children: [{ path: ":d/:e", id: "deep" }] },
              { path: ":c", id: "c" },
              { path: ":a/:b", id: "ab" },
            ],
          },
        ],
        "/x/y",
        { routeIds: ["parent", "c"], params: { p: "x", c: "y" } },
      );
    });

    it("matches a literal `$` after a param", () => {
      let routes: DataRouteObject[] = [
        { path: "/invoice/:id$?", id: "invoice" },
      ];

      assertSameBehavior(routes, "/invoice/123$", {
        routeIds: ["invoice"],
        params: { id: "123" },
      });
      assertSameBehavior(routes, "/invoice/123", null);
    });

    it("matches below a `//` path only where the pathname has an empty segment", () => {
      let routes: DataRouteObject[] = [
        {
          path: "/users/:id",
          id: "user",
          children: [
            {
              path: "/users/:id//",
              id: "empty",
              children: [{ path: "edit?", id: "edit" }],
            },
          ],
        },
      ];

      assertSameBehavior(routes, "/users/123/edit", null);
      assertSameBehavior(
        routes,
        "/users/123/edit",
        { routeIds: ["user"], params: { id: "123" } },
        true,
      );
      assertSameBehavior(routes, "/users/123//", {
        routeIds: ["user", "empty", "edit"],
        params: { id: "123" },
      });
    });

    it("matches children that add no segments under a splat parent", () => {
      assertSameBehavior(
        [
          {
            path: "/:lang?/files/*",
            id: "files",
            children: [{ path: "/files/*/", id: "child" }],
          },
        ],
        "/files",
        { routeIds: ["files", "child"], params: { "*": "" } },
      );
      assertSameBehavior(
        [
          {
            path: "/files/:lang?/*",
            id: "files",
            children: [{ path: "", id: "empty" }],
          },
        ],
        "/files/en/a",
        { routeIds: ["files", "empty"], params: { lang: "en", "*": "a" } },
        true,
      );
    });

    it("matches encoded dot segments and backslashes as written", () => {
      assertSameBehavior([{ path: "/:name?", id: "name" }], "/%2e", {
        routeIds: ["name"],
        params: { name: "." },
      });
      assertSameBehavior(
        [{ path: "/:name?", id: "name" }],
        "/a/%2e%2e/b",
        null,
      );
      assertSameBehavior([{ path: "/:name?/*", id: "name" }], "/a/%2e%2e/b", {
        routeIds: ["name"],
        params: { name: "a", "*": "../b" },
      });
      assertSameBehavior(
        [
          {
            path: "/:name?",
            id: "name",
            children: [{ path: "child", id: "child" }],
          },
        ],
        "/%5Cx/child",
        null,
      );
      assertSameBehavior(
        [
          {
            path: "/:name?",
            id: "name",
            children: [{ path: "child", id: "child" }],
          },
        ],
        "/%5C/child",
        null,
      );
    });

    it("matches pathnames without a leading slash or with malformed encoding like the default", () => {
      assertSameBehavior([{ path: "/:p?", id: "p" }], "users", null);
      assertSameBehavior([{ path: "/:p?", id: "p" }], "/a%E0%A4%A", {
        routeIds: ["p"],
        params: { p: "a%E0%A4%A" },
      });
    });

    it("keeps empty segments within a route path", () => {
      let routes: DataRouteObject[] = [{ path: "/a//b?", id: "a" }];

      assertSameBehavior(routes, "/a//b", { routeIds: ["a"], params: {} });
      assertSameBehavior(routes, "/a/b", null);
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
      assertSameBehavior(routes, "/users/123//", {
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
      assertSameBehavior([{ path: "/files/*", id: "files" }], "/files/a%2Fb", {
        routeIds: ["files"],
        params: { "*": "a/b" },
      });
      assertSameBehavior([{ path: "/g/:x?", id: "g" }], "/g/a%252Fb", {
        routeIds: ["g"],
        params: { x: "a/b" },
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

    it("breaks a cycle among equally specific matches by variant order", () => {
      // `ab` goes before its later sibling `c`, `c` fills `:p` before `deep`
      // leaves it empty, and `deep`'s layout is declared before `ab`
      let routes: DataRouteObject[] = [
        {
          path: ":p?",
          id: "parent",
          children: [
            { id: "layout", children: [{ path: ":d/:e", id: "deep" }] },
            { path: ":a/:b", id: "ab" },
            { path: ":c", id: "c" },
          ],
        },
      ];

      let routePattern = new RoutePatternDataRouteMatcher("/");
      routePattern.update(routes);
      expect(summarizeMatches(routePattern.match("/x/y"))).toEqual({
        routeIds: ["parent", "c"],
        params: { p: "x", c: "y" },
      });

      // The same cycle with a nested child in place of the layout
      routePattern.update([
        {
          path: ":p?",
          id: "parent",
          children: [
            { path: ":d", id: "d", children: [{ path: ":e/:f", id: "ef" }] },
            { path: ":a/:b/:c", id: "abc" },
            { path: ":u?/:v", id: "uv" },
          ],
        },
      ]);
      expect(summarizeMatches(routePattern.match("/x/y/z"))).toEqual({
        routeIds: ["parent", "uv"],
        params: { p: "x", u: "y", v: "z" },
      });
    });

    it("doesn't match unpaired surrogates and matches line breaks in splats", () => {
      let routePattern = new RoutePatternDataRouteMatcher("/");
      routePattern.update([{ path: "/files/*", id: "files" }]);

      expect(routePattern.match("/files/a\uD800")).toBeNull();
      expect(summarizeMatches(routePattern.match("/files/a%0Ab"))).toEqual({
        routeIds: ["files"],
        params: { "*": "a\nb" },
      });

      let v6Regex = new V6RegExMatcher("/");
      v6Regex.update([{ path: "/files/*", id: "files" }]);
      expect(v6Regex.match("/files/a%0Ab")).toBeNull();
    });

    it("ranks optional segment variants by positional specificity", () => {
      let routes: DataRouteObject[] = [
        { path: "/:lang?/docs?/:page?", id: "docs" },
      ];

      let v6Regex = new V6RegExMatcher("/");
      let routePattern = new RoutePatternDataRouteMatcher("/");

      v6Regex.update(routes);
      routePattern.update(routes);

      expect(summarizeMatches(v6Regex.match("/docs/docs"))).toEqual({
        routeIds: ["docs"],
        params: { lang: "docs" },
      });
      expect(summarizeMatches(routePattern.match("/docs/docs"))).toEqual({
        routeIds: ["docs"],
        params: { page: "docs" },
      });
    });
  });
});
