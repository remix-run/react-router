import {
  basenameStartsWithBase,
  getPrerenderOutputPathname,
  stripViteBase,
} from "./prerender-paths";

describe("prerender path helpers", () => {
  describe("basenameStartsWithBase", () => {
    test("matches when base and basename are identical with or without trailing slashes", () => {
      expect(basenameStartsWithBase("/test/", "/test/")).toBe(true);
      expect(basenameStartsWithBase("/test", "/test/")).toBe(true);
      expect(basenameStartsWithBase("/test/", "/test")).toBe(true);
      expect(basenameStartsWithBase("/test", "/test")).toBe(true);
    });

    test("matches when basename is nested under base", () => {
      expect(basenameStartsWithBase("/mybase/app/", "/mybase/")).toBe(true);
      expect(basenameStartsWithBase("/mybase/app", "/mybase/")).toBe(true);
      expect(basenameStartsWithBase("/mybase/app", "/mybase")).toBe(true);
      expect(basenameStartsWithBase("/base", "/")).toBe(true);
    });

    test("rejects mismatched or partial-segment prefixes", () => {
      expect(basenameStartsWithBase("/notmybase/", "/mybase/")).toBe(false);
      expect(basenameStartsWithBase("/mybase2", "/mybase")).toBe(false);
      expect(basenameStartsWithBase("/mybase2/", "/mybase/")).toBe(false);
      expect(
        basenameStartsWithBase("/app/", "https://cdn.example.com/assets/"),
      ).toBe(false);
    });
  });

  describe("stripViteBase", () => {
    test("returns pathname unchanged when base is root, undefined, or relative", () => {
      expect(stripViteBase("/", "/")).toBe("/");
      expect(stripViteBase("/about/", "/")).toBe("/about/");
      expect(stripViteBase("/base/page.data", "/")).toBe("/base/page.data");
      expect(stripViteBase("/base/page/", undefined)).toBe("/base/page/");
      expect(stripViteBase("/test/about/", "./")).toBe("/test/about/");
      expect(stripViteBase("/test/about/", "")).toBe("/test/about/");
    });

    test("strips matching subpath base for root, nested, data, and resource paths", () => {
      expect(stripViteBase("/test/", "/test/")).toBe("/");
      expect(stripViteBase("/test", "/test/")).toBe("/");
      expect(stripViteBase("/test/", "/test")).toBe("/");
      expect(stripViteBase("/test/_.data", "/test/")).toBe("/_.data");
      expect(stripViteBase("/test/about/", "/test/")).toBe("/about/");
      expect(stripViteBase("/test/about.data", "/test/")).toBe("/about.data");
      expect(stripViteBase("/test/json.json", "/test/")).toBe("/json.json");
      expect(stripViteBase("/test/json.json.data", "/test/")).toBe(
        "/json.json.data",
      );
      expect(stripViteBase("/foo/bar/nested/page/", "/foo/bar/")).toBe(
        "/nested/page/",
      );
    });

    test("strips only base when basename is nested inside base", () => {
      expect(stripViteBase("/mybase/dashboard/", "/mybase/")).toBe(
        "/dashboard/",
      );
      expect(stripViteBase("/mybase/dashboard/_.data", "/mybase/")).toBe(
        "/dashboard/_.data",
      );
      expect(stripViteBase("/mybase/dashboard/about/", "/mybase/")).toBe(
        "/dashboard/about/",
      );
      expect(stripViteBase("/mybase/dashboard/about.data", "/mybase/")).toBe(
        "/dashboard/about.data",
      );
    });

    test("respects segment boundaries and returns null when base does not match", () => {
      expect(stripViteBase("/", "/test/")).toBeNull();
      expect(stripViteBase("/testing/", "/test/")).toBeNull();
      expect(stripViteBase("/testing/about/", "/test")).toBeNull();
      expect(stripViteBase("/test.data", "/test/")).toBeNull();
      expect(stripViteBase("/notmybase/about/", "/mybase/")).toBeNull();
    });

    test("handles full URL bases", () => {
      expect(
        stripViteBase("/repo/about/", "https://user.github.io/repo/"),
      ).toBe("/about/");
      expect(stripViteBase("/repo/", "https://user.github.io/repo/")).toBe("/");
      expect(
        stripViteBase("/app/about/", "https://cdn.example.com/assets/"),
      ).toBeNull();
      expect(stripViteBase("/app/about/", "https://cdn.example.com/")).toBe(
        "/app/about/",
      );
    });

    test("handles percent-encoded / multibyte bases and case-insensitive matching", () => {
      expect(
        stripViteBase(
          "/%E3%83%86%E3%82%B9%E3%83%88/about/",
          "/%E3%83%86%E3%82%B9%E3%83%88/",
        ),
      ).toBe("/about/");
      expect(
        stripViteBase("/%E3%83%86%E3%82%B9%E3%83%88/about/", "/テスト/"),
      ).toBe("/about/");
      expect(stripViteBase("/Test/about/", "/test/")).toBe("/about/");
    });
  });

  describe("getPrerenderOutputPathname", () => {
    test("strips matching base and falls back to original pathname when unmatched", () => {
      expect(getPrerenderOutputPathname("/test/", "/test/")).toBe("/");
      expect(getPrerenderOutputPathname("/test/about/", "/test/")).toBe(
        "/about/",
      );
      expect(getPrerenderOutputPathname("/test/about.data", "/test/")).toBe(
        "/about.data",
      );
      expect(getPrerenderOutputPathname("/base/page/", "/")).toBe(
        "/base/page/",
      );
      expect(getPrerenderOutputPathname("/notmybase/about/", "/mybase/")).toBe(
        "/notmybase/about/",
      );
      expect(
        getPrerenderOutputPathname(
          "/app/about/",
          "https://cdn.example.com/assets/",
        ),
      ).toBe("/app/about/");
    });
  });
});
