import { href } from "../lib/href";
import { matchPath } from "../lib/router/utils";

describe("href", () => {
  it.each([
    ["/*", { "*": "/example.com/a//b" }, "/example.com/a//b"],
    ["/:lang?/*", { "*": "//example.com/path" }, "/example.com/path"],
    ["/:org/:repo", { org: "", repo: "example.com" }, "/example.com"],
  ])("normalizes leading separators for %s", (pattern, params, expected) => {
    let result = href(pattern, params);
    expect(result).toBe(expected);
    expect(new URL(result, "https://app.example/").origin).toBe(
      "https://app.example",
    );
  });

  it.each(["/de//example.com/path", "/de/%2Fexample.com/path"])(
    "interpolates splats matched from %s",
    (pathname) => {
      let match = matchPath("/:lang/*", pathname);
      let result = href("/:lang?/*", { "*": match!.params["*"] });
      expect(result).toBe("/example.com/path");
      expect(new URL(result, "https://app.example/").origin).toBe(
        "https://app.example",
      );
    },
  );

  it("works with param-less paths", () => {
    expect(href("/a/b/c")).toBe("/a/b/c");
  });

  it("works with params", () => {
    expect(href("/a/:b", { b: "hello", z: "ignored" })).toBe("/a/hello");
    expect(href("/a/:b?", { b: "hello", z: "ignored" })).toBe("/a/hello");
    expect(href("/a/:b?")).toBe("/a");
    expect(href("/:b?")).toBe("/");
    expect(href("/a/:e-z", { "e-z": "hello" })).toBe("/a/hello");
  });

  it("works with repeated params", () => {
    expect(href("/a/:b?/:b/:b?/:b", { b: "hello" })).toBe(
      "/a/hello/hello/hello/hello",
    );
    expect(href("/a/:c?/:b/:c?/:b", { b: "hello" })).toBe("/a/hello/hello");
  });

  it("works with splats", () => {
    expect(href("/a/*", { "*": "b/c" })).toBe("/a/b/c");
    expect(href("/a/*", {})).toBe("/a");
    expect(href("/a/*", { "*": null as any })).toBe("/a");
  });

  it("works with malformed splats", () => {
    // this is how packages\react-router\lib\router\utils.ts: compilePath() will handle these routes.
    expect(href("/a/z*", { "*": "b/c" })).toBe("/a/z/b/c");
    expect(href("/a/z*", {})).toBe("/a/z");
  });

  it("throws when required params are missing", () => {
    expect(() => href("/a/:b")).toThrow(
      `Path '/a/:b' requires param 'b' but it was not provided`,
    );
    expect(() => href("/a/:b", { b: null as any })).toThrow(
      `Path '/a/:b' requires param 'b' but it was not provided`,
    );
  });

  it("works with periods", () => {
    expect(href("/a/:b.zip", { b: "hello" })).toBe("/a/hello.zip");
  });

  it("keeps the slash of an omitted optional param followed by static text", () => {
    expect(href("/sitemap/:lang?.xml", { lang: "en" })).toBe("/sitemap/en.xml");
    expect(href("/sitemap/:lang?.xml")).toBe("/sitemap/.xml");
    expect(href("/:lang?.xml")).toBe("/.xml");
    // the generated path matches its own pattern
    let match = matchPath("/sitemap/:lang?.xml", href("/sitemap/:lang?.xml"));
    expect(match?.params).toStrictEqual({ lang: undefined });
  });

  it("encodes param values that contain a /", () => {
    expect(href("/products/:id", { id: "shoes/2026-summer" })).toBe(
      "/products/shoes%2F2026-summer",
    );
  });

  it("encodes param values that contain # or ?", () => {
    expect(href("/products/:id", { id: "abc#frag" })).toBe(
      "/products/abc%23frag",
    );
    // "?" is escaped (it would start the query string), "=" is not (it is a
    // valid pchar in a path segment, unlike in a query string)
    expect(href("/products/:id", { id: "abc?x=1" })).toBe(
      "/products/abc%3Fx=1",
    );
  });

  it("preserves characters RFC 3986 allows literally in a path segment", () => {
    // pchar sub-delims plus ":" and "@" — see RFC 3986 §3.3
    expect(href("/products/:id", { id: "$&+,;=:@" })).toBe(
      "/products/$&+,;=:@",
    );
    // e.g. a semver build suffix survives untouched
    expect(href("/releases/:version", { version: "1.0.0+1" })).toBe(
      "/releases/1.0.0+1",
    );
  });

  it("encodes splat param values while preserving segments", () => {
    expect(href("/:param/*", { param: "a?b/c#d", "*": "e?f/g#h" })).toBe(
      "/a%3Fb%2Fc%23d/e%3Ff/g%23h",
    );
    expect(href("/releases/*", { "*": "v1/1.0.0+1" })).toBe(
      "/releases/v1/1.0.0+1",
    );
  });

  it("round-trips through matchPath for param values with special characters", () => {
    let pattern = "/products/:id";
    for (let id of [
      "shoes/2026-summer",
      "abc#frag",
      "abc?x=1",
      "a b",
      "$&+,;=:@",
      "1.0.0+1",
    ]) {
      let result = href(pattern, { id });
      // before the fix, href()'s own output didn't match its own pattern
      let match = matchPath(pattern, result);
      expect(match).not.toBeNull();
      expect(decodeURIComponent(match!.params.id!)).toBe(id);
    }
  });

  it.each([
    ["/users/:id/edit", { id: ".." }],
    ["/files/:name.", { name: "." }],
    ["/files/:name./download", { name: "." }],
    ["/:lang?/about", { lang: ".." }],
    // the omitted optional param leaves its "." suffix on the previous segment
    ["/users/:id/:ext?./edit", { id: "." }],
  ])("throws when a param in %s produces a .. segment", (path, params) => {
    // URLs resolve these (and their %2E forms) by removing the preceding segment
    expect(() => href(path, params)).toThrow(
      /cannot produce a "\.\." path segment/,
    );
  });

  it("allows dots that don't form a .. segment", () => {
    expect(href("/users/:id", { id: "..." })).toBe("/users/...");
    // a single dot only drops its own segment, like an empty value
    expect(href("/users/:id/edit", { id: "." })).toBe("/users/./edit");
    expect(href("/files/:name.txt", { name: "." })).toBe("/files/..txt");
    expect(href("/files/:name", { name: "%2E%2E" })).toBe("/files/%252E%252E");
    // the omitted optional param leaves its ".txt" suffix on the ".." segment
    expect(href("/files/:name/:ext?.txt", { name: ".." })).toBe(
      "/files/...txt",
    );
  });

  it.each(["a/../b", "a/..", "a//../..", "./a"])(
    "allows splat dot segments that stay within the splat: %s",
    (splat) => {
      let result = href("/files/*", { "*": splat });
      expect(result).toBe(`/files/${splat}`);
      expect(
        new URL(result, "https://app.example/").pathname.startsWith("/files/"),
      ).toBe(true);
    },
  );

  it.each(["..", "../admin", "a/../../admin", "./.."])(
    "throws when a splat climbs above the splat: %s",
    (splat) => {
      expect(() => href("/files/*", { "*": splat })).toThrow(
        /cannot navigate above the splat/,
      );
      expect(() => href("*", { "*": splat })).toThrow(
        /cannot navigate above the splat/,
      );
    },
  );

  it("checks named params before a splat and starts splat depth at the splat", () => {
    expect(() => href("/files/:name/*", { name: "..", "*": "a" })).toThrow(
      /cannot produce a "\.\." path segment/,
    );
    expect(href("/files/:name/*", { name: "x", "*": "a/.." })).toBe(
      "/files/x/a/..",
    );
    expect(() => href("/files/:name/*", { name: "x", "*": "../y" })).toThrow(
      /cannot navigate above the splat/,
    );
  });

  it("coerces values to strings", () => {
    expect(href("/:a/:b", { a: 1, b: true })).toBe("/1/true");
  });
});
