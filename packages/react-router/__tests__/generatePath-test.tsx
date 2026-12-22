import { generatePath, matchRoutes } from "react-router";

describe("generatePath", () => {
  it.each([
    ["/*", "/example.com/a//b", "/example.com/a//b"],
    ["/:lang?/*", "//example.com/path", "/example.com/path"],
  ])("normalizes leading separators for %s", (pattern, splat, expected) => {
    let result = generatePath(pattern, { "*": splat });
    expect(result).toBe(expected);
    expect(new URL(result, "https://app.example/").origin).toBe(
      "https://app.example",
    );
  });

  it.each([
    ["/*", "\\example.com/path", "/%5Cexample.com/path"],
    ["*", "\\/example.com/path", "%5C/example.com/path"],
  ])("encodes leading backslashes for %s", (pattern, splat, expected) => {
    let result = generatePath(pattern, { "*": splat });
    expect(result).toBe(expected);
    expect(new URL(result, "https://app.example/").origin).toBe(
      "https://app.example",
    );
  });

  it.each([
    ["/files/*", "a%20b/%2F", "/files/a%2520b/%252F"],
    ["/files/*", "a?download=1#top", "/files/a%3Fdownload=1%23top"],
    ["/files/*", "a b/café\\file", "/files/a%20b/caf%C3%A9%5Cfile"],
    ["/files/*", "a\tb", "/files/a%09b"],
    [
      "*",
      "a?next=https://example.com/#top",
      "a%3Fnext=https://example.com/%23top",
    ],
    ["*", "1:a", "1:a"],
    ["*", " example/path", "%20example/path"],
  ])(
    "encodes splat values as pathname segments for %s with %j",
    (pattern, splat, expected) => {
      expect(generatePath(pattern, { "*": splat })).toBe(expected);
    },
  );

  it.each([
    ["/*", "/\t/example.com/path", "/%09/example.com/path"],
    ["/*", "/\n/example.com/path", "/%0A/example.com/path"],
    ["/*", "/\r/example.com/path", "/%0D/example.com/path"],
    ["*", "\u0000//example.com/path", "%00//example.com/path"],
    ["*", " //example.com/path", "%20//example.com/path"],
    ["*", "ht\ttps://example.com/path", "ht%09tps://example.com/path"],
  ])(
    "encodes control characters in splat values for %s with %j",
    (pattern, splat, expected) => {
      let result = generatePath(pattern, { "*": splat });
      expect(result).toBe(expected);
      expect(new URL(result, "https://app.example/").origin).toBe(
        "https://app.example",
      );
    },
  );

  it("encodes colons in the first segment of relative patterns", () => {
    for (let result of [
      generatePath("*", { "*": "https://example.com/path" }),
      generatePath(":protocol/*", {
        protocol: "https:",
        "*": "/example.com/path",
      }),
    ]) {
      expect(result).toBe("https%3A//example.com/path");
      expect(new URL(result, "https://app.example/").origin).toBe(
        "https://app.example",
      );
    }
  });

  describe("with no params", () => {
    it("returns the unmodified path", () => {
      expect(generatePath("/")).toBe("/");
      expect(generatePath("/courses")).toBe("/courses");
    });
  });

  describe("with params", () => {
    it("returns the path without those params interpolated", () => {
      expect(generatePath("/courses/:id", { id: "routing" })).toBe(
        "/courses/routing",
      );
      expect(
        generatePath("/courses/:id/student/:studentId", {
          id: "routing",
          studentId: "matt",
        }),
      ).toBe("/courses/routing/student/matt");
      expect(generatePath("/courses/*", { "*": "routing/grades" })).toBe(
        "/courses/routing/grades",
      );
      expect(generatePath("*", { "*": "routing/grades" })).toBe(
        "routing/grades",
      );
      expect(generatePath("/*", {})).toBe("/");
    });
    it("handles * in parameter values", () => {
      expect(generatePath("/courses/:name", { name: "foo*" })).toBe(
        "/courses/foo*",
      );
      expect(generatePath("/courses/:name", { name: "*foo" })).toBe(
        "/courses/*foo",
      );
      expect(generatePath("/courses/:name", { name: "*f*oo*" })).toBe(
        "/courses/*f*oo*",
      );
      expect(
        generatePath("/courses/:name", {
          name: "foo*",
          "*": "splat_should_not_be_added",
        }),
      ).toBe("/courses/foo*");
    });
    it("handles a 0 parameter", () => {
      // incorrect usage but worked in 6.3.0 so keep it to avoid the regression
      expect(generatePath("/courses/:id", { id: 0 })).toBe("/courses/0");
      // incorrect usage but worked in 6.3.0 so keep it to avoid the regression
      expect(generatePath("/courses/*", { "*": 0 })).toBe("/courses/0");
    });

    it("handles dashes in dynamic params", () => {
      expect(generatePath("/courses/:foo-bar", { "foo-bar": "baz" })).toBe(
        "/courses/baz",
      );
    });
  });

  describe("with extraneous params", () => {
    it("ignores them", () => {
      expect(generatePath("/", { course: "routing" })).toBe("/");
      expect(generatePath("/courses", { course: "routing" })).toBe("/courses");
    });
  });

  describe("with missing params", () => {
    it("throws an error", () => {
      expect(() => {
        generatePath("/:lang/login", {});
      }).toThrow(/Missing ":lang" param/);
    });
  });

  describe("with a missing splat", () => {
    it("omits the splat and trims the trailing slash", () => {
      expect(generatePath("/courses/*", {})).toBe("/courses");
    });
  });

  describe("with optional params", () => {
    it("adds optional dynamic params where appropriate", () => {
      let path = "/:one?/:two?/:three?";
      expect(generatePath(path, { one: "uno" })).toBe("/uno");
      expect(generatePath(path, { one: "uno", two: "dos" })).toBe("/uno/dos");
      expect(
        generatePath(path, {
          one: "uno",
          two: "dos",
          three: "tres",
        }),
      ).toBe("/uno/dos/tres");
      expect(generatePath(path, { one: "uno", three: "tres" })).toBe(
        "/uno/tres",
      );
      expect(generatePath(path, { two: "dos" })).toBe("/dos");
      expect(generatePath(path, { two: "dos", three: "tres" })).toBe(
        "/dos/tres",
      );
    });

    it("strips optional aspects of static segments", () => {
      expect(generatePath("/one?/two?/:three?", {})).toBe("/one/two");
      expect(generatePath("/one?/two?/:three?", { three: "tres" })).toBe(
        "/one/two/tres",
      );
    });

    it("handles intermixed segments", () => {
      let path = "/one?/:two?/three/:four/*";
      expect(generatePath(path, { four: "cuatro" })).toBe("/one/three/cuatro");
      expect(
        generatePath(path, {
          two: "dos",
          four: "cuatro",
        }),
      ).toBe("/one/dos/three/cuatro");
      expect(
        generatePath(path, {
          two: "dos",
          four: "cuatro",
          "*": "splat",
        }),
      ).toBe("/one/dos/three/cuatro/splat");
      expect(
        generatePath(path, {
          two: "dos",
          four: "cuatro",
          "*": "splat/and/then/some",
        }),
      ).toBe("/one/dos/three/cuatro/splat/and/then/some");
    });
  });

  describe("with a param that contains a /", () => {
    it("properly encodes the slash", () => {
      expect(generatePath("/courses/:id/grades", { id: "a/b" })).toBe(
        "/courses/a%2Fb/grades",
      );
    });
  });

  describe("param encoding", () => {
    it("encodes characters that would change the URL structure", () => {
      expect(generatePath("/courses/:id", { id: "a b?c#d%e" })).toBe(
        "/courses/a%20b%3Fc%23d%25e",
      );
      expect(generatePath("/courses/:id", { id: "café…" })).toBe(
        "/courses/caf%C3%A9%E2%80%A6",
      );
      expect(generatePath("/courses/*", { "*": "a b?c#/d%e" })).toBe(
        "/courses/a%20b%3Fc%23/d%25e",
      );
      expect(generatePath("/courses/*", { "*": "café/…" })).toBe(
        "/courses/caf%C3%A9/%E2%80%A6",
      );
    });

    it("preserves characters RFC 3986 allows literally in a path segment", () => {
      // pchar sub-delims plus ":" and "@" — see RFC 3986 §3.3
      expect(generatePath("/courses/:id", { id: "$&+,;=:@" })).toBe(
        "/courses/$&+,;=:@",
      );
      expect(generatePath("/courses/*", { "*": "$&+,/;=:@" })).toBe(
        "/courses/$&+,/;=:@",
      );
      // e.g. a semver build suffix survives untouched
      expect(generatePath("/releases/:version", { version: "1.0.0+1" })).toBe(
        "/releases/1.0.0+1",
      );
      expect(generatePath("/releases/*", { "*": "react/1.0.0+1" })).toBe(
        "/releases/react/1.0.0+1",
      );
    });

    it.each([
      "/files/a%3Fb%23c",
      "/files/100%25",
      "/files/my%20report/caf%C3%A9",
    ])("round-trips splat values matched from %s", (pathname) => {
      let match = matchRoutes([{ path: "/files/*" }], pathname)![0];
      expect(generatePath("/files/*", { "*": match.params["*"]! })).toBe(
        pathname,
      );
    });
  });

  describe("dot segments", () => {
    it.each([
      ["/users/:id/edit", { id: ".." }],
      ["/files/:name.", { name: "." }],
      ["/files/:name./download", { name: "." }],
      ["/:lang?/about", { lang: ".." }],
    ])("throws when a param in %s produces a .. segment", (path, params) => {
      // URLs resolve these (and their %2E forms) by removing the preceding segment
      expect(() => generatePath(path, params)).toThrow(
        /cannot produce a "\.\." path segment/,
      );
    });

    it("allows dots that don't form a .. segment", () => {
      expect(generatePath("/users/:id", { id: "..." })).toBe("/users/...");
      // a single dot only drops its own segment, like an empty value
      expect(generatePath("/users/:id/edit", { id: "." })).toBe(
        "/users/./edit",
      );
      expect(generatePath("/files/:name.txt", { name: "." })).toBe(
        "/files/..txt",
      );
      expect(generatePath("/files/:name", { name: "%2E%2E" })).toBe(
        "/files/%252E%252E",
      );
    });

    it.each(["a/../b", "a/..", "a//../..", "./a"])(
      "allows splat dot segments that stay within the splat: %s",
      (splat) => {
        let result = generatePath("/files/*", { "*": splat });
        expect(result).toBe(`/files/${splat}`);
        expect(
          new URL(result, "https://app.example/").pathname.startsWith(
            "/files/",
          ),
        ).toBe(true);
      },
    );

    it.each(["..", "../admin", "a/../../admin", "./.."])(
      "throws when a splat climbs above the splat: %s",
      (splat) => {
        expect(() => generatePath("/files/*", { "*": splat })).toThrow(
          /cannot navigate above the splat/,
        );
        expect(() => generatePath("*", { "*": splat })).toThrow(
          /cannot navigate above the splat/,
        );
      },
    );

    it("checks named params before a splat and starts splat depth at the splat", () => {
      expect(() =>
        generatePath("/files/:name/*", { name: "..", "*": "a" }),
      ).toThrow(/cannot produce a "\.\." path segment/);
      expect(generatePath("/files/:name/*", { name: "x", "*": "a/.." })).toBe(
        "/files/x/a/..",
      );
      expect(() =>
        generatePath("/files/:name/*", { name: "x", "*": "../y" }),
      ).toThrow(/cannot navigate above the splat/);
    });
  });

  it("throws only on missing named parameters, but not missing splat params", () => {
    expect(() => generatePath(":foo")).toThrow();
    expect(() => generatePath("/:foo")).toThrow();
    expect(() => generatePath("*")).not.toThrow();
    expect(() => generatePath("/*")).not.toThrow();
  });

  it("only interpolates and does not add slashes", () => {
    let consoleWarn = jest.spyOn(console, "warn").mockImplementation(() => {});

    expect(generatePath("*")).toBe("");
    expect(generatePath("/*")).toBe("/");

    expect(generatePath("foo*")).toBe("foo");
    expect(generatePath("/foo*")).toBe("/foo");

    expect(generatePath(":foo", { foo: "bar" })).toBe("bar");
    expect(generatePath("/:foo", { foo: "bar" })).toBe("/bar");

    expect(generatePath("*", { "*": "bar" })).toBe("bar");
    expect(generatePath("/*", { "*": "bar" })).toBe("/bar");

    // No support for partial dynamic params
    expect(generatePath("foo:bar", { bar: "baz" })).toBe("foo:bar");
    expect(generatePath("/foo:bar", { bar: "baz" })).toBe("/foo:bar");

    // Partial splats are treated as independent path segments
    expect(generatePath("foo*", { "*": "bar" })).toBe("foo/bar");
    expect(generatePath("/foo*", { "*": "bar" })).toBe("/foo/bar");

    // Ensure we warn on partial splat usages
    expect(consoleWarn.mock.calls).toMatchInlineSnapshot(`
      [
        [
          "Route path "foo*" will be treated as if it were "foo/*" because the \`*\` character must always follow a \`/\` in the pattern. To get rid of this warning, please change the route path to "foo/*".",
        ],
        [
          "Route path "/foo*" will be treated as if it were "/foo/*" because the \`*\` character must always follow a \`/\` in the pattern. To get rid of this warning, please change the route path to "/foo/*".",
        ],
        [
          "Route path "foo*" will be treated as if it were "foo/*" because the \`*\` character must always follow a \`/\` in the pattern. To get rid of this warning, please change the route path to "foo/*".",
        ],
        [
          "Route path "/foo*" will be treated as if it were "/foo/*" because the \`*\` character must always follow a \`/\` in the pattern. To get rid of this warning, please change the route path to "/foo/*".",
        ],
      ]
    `);

    consoleWarn.mockRestore();
  });

  describe("with params followed by static text", () => {
    it("interpolates params with file extensions", () => {
      expect(generatePath("/books/:id.json", { id: "42" })).toBe(
        "/books/42.json",
      );
      expect(generatePath("/api/:resource.xml", { resource: "users" })).toBe(
        "/api/users.xml",
      );
      expect(generatePath("/:lang.html", { lang: "en" })).toBe("/en.html");
    });

    it("handles multiple extensions", () => {
      expect(generatePath("/files/:name.tar.gz", { name: "archive" })).toBe(
        "/files/archive.tar.gz",
      );
      expect(generatePath("/:file.min.js", { file: "app" })).toBe(
        "/app.min.js",
      );
    });
  });

  describe("numeric parameters", () => {
    it("supports required numeric parameters", () => {
      expect(generatePath("/courses/:id", { id: 123 })).toBe("/courses/123");
      expect(generatePath("/courses/*", { "*": 123 })).toBe("/courses/123");
    });

    it("supports multiple required numeric parameters", () => {
      expect(
        generatePath("/courses/:id/student/:studentId", {
          id: 123,
          studentId: 456,
        }),
      ).toBe("/courses/123/student/456");
    });

    it("supports optional numeric parameters", () => {
      let path = "/:one?/:two?/:three?";
      expect(generatePath(path, { one: 1 })).toBe("/1");
      expect(generatePath(path, { one: 1, two: 2 })).toBe("/1/2");
      expect(generatePath(path, { one: 1, three: 3 })).toBe("/1/3");
    });

    it("supports mixed string/number parameters", () => {
      expect(
        generatePath("/courses/:id/student/:studentId", {
          id: 123,
          studentId: "matt",
        }),
      ).toBe("/courses/123/student/matt");

      expect(
        generatePath("/courses/:id/student/:studentId", {
          id: "routing",
          studentId: 456,
        }),
      ).toBe("/courses/routing/student/456");
    });

    it("maintains existing string behavior", () => {
      expect(generatePath("/courses/:id", { id: "routing" })).toBe(
        "/courses/routing",
      );
      expect(generatePath("/courses/*", { "*": "routing/grades" })).toBe(
        "/courses/routing/grades",
      );
    });
  });
});
