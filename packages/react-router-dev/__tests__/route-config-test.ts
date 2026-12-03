import path from "node:path";
import { normalize as normalizePath } from "pathe";

import {
  validateRouteConfig,
  configRoutesToRouteManifest,
  route,
  layout,
  index,
  prefix,
  relative,
} from "../config/routes";

const cleanPathsForSnapshot = (obj: any): any =>
  JSON.parse(
    JSON.stringify(obj, (_key, value) =>
      typeof value === "string" && path.isAbsolute(value)
        ? normalizePath(value.replace(process.cwd(), "{{CWD}}"))
        : value,
    ),
  );

describe("route config", () => {
  describe("validateRouteConfig", () => {
    it("validates a route config", () => {
      const routeConfig = prefix("prefix", [
        route("parent", "parent.tsx", [route("child", "child.tsx")]),
      ]);
      expect(
        validateRouteConfig({
          routeConfigFile: "routes.ts",
          routeConfig,
        }),
      ).toEqual({
        valid: true,
        routeConfig,
      });
    });

    it("is invalid when not an array", () => {
      let result = validateRouteConfig({
        routeConfigFile: "routes.ts",
        routeConfig: route("path", "file.tsx"),
      });

      expect(result.valid).toBe(false);
      expect(!result.valid && result.message).toMatchInlineSnapshot(
        `"Route config in "routes.ts" must be an array."`,
      );
    });

    it("is invalid when route is a promise", () => {
      let result = validateRouteConfig({
        routeConfigFile: "routes.ts",
        /* @ts-expect-error */
        routeConfig: [route("parent", "parent.tsx", [Promise.resolve({})])],
      });

      expect(result.valid).toBe(false);
      expect(!result.valid && result.message).toMatchInlineSnapshot(`
        "Route config in "routes.ts" is invalid.

        Path: routes.0.children.0
        Invalid type: Expected object but received a promise. Did you forget to await?"
      `);
    });

    it("is invalid when file is missing", () => {
      let result = validateRouteConfig({
        routeConfigFile: "routes.ts",
        /* @ts-expect-error */
        routeConfig: [route("parent", "parent.tsx", [{ id: "child" }])],
      });

      expect(result.valid).toBe(false);
      expect(!result.valid && result.message).toMatchInlineSnapshot(`
        "Route config in "routes.ts" is invalid.

        Path: routes.0.children.0.file
        Invalid key: Expected "file" but received undefined"
      `);
    });

    it("is invalid it uses the 'root' id", () => {
      let result = validateRouteConfig({
        routeConfigFile: "routes.ts",
        routeConfig: [route("/", "root.tsx", { id: "root" })],
      });

      expect(result.valid).toBe(false);
      expect(!result.valid && result.message).toMatchInlineSnapshot(`
        "Route config in "routes.ts" is invalid.

        Path: routes.0.id
        A route cannot use the reserved id 'root'."
      `);
    });

    it("is invalid when property is wrong type", () => {
      let result = validateRouteConfig({
        routeConfigFile: "routes.ts",
        /* @ts-expect-error */
        routeConfig: [route("parent", "parent.tsx", [{ file: 123 }])],
      });

      expect(result.valid).toBe(false);
      expect(!result.valid && result.message).toMatchInlineSnapshot(`
        "Route config in "routes.ts" is invalid.

        Path: routes.0.children.0.file
        Invalid type: Expected string but received 123"
      `);
    });

    it("shows multiple error messages", () => {
      let result = validateRouteConfig({
        routeConfigFile: "routes.ts",
        routeConfig: [
          /* @ts-expect-error */
          route("parent", "parent.tsx", [
            { id: "child" },
            { file: 123 },
            Promise.resolve(),
          ]),
        ],
      });

      expect(result.valid).toBe(false);
      expect(!result.valid && result.message).toMatchInlineSnapshot(`
        "Route config in "routes.ts" is invalid.

        Path: routes.0.children.0.file
        Invalid key: Expected "file" but received undefined

        Path: routes.0.children.1.file
        Invalid type: Expected string but received 123

        Path: routes.0.children.2
        Invalid type: Expected object but received a promise. Did you forget to await?"
      `);
    });
  });

  describe("route helpers", () => {
    describe("route", () => {
      it("supports basic routes", () => {
        expect(route("path", "file.tsx")).toMatchInlineSnapshot(`
          {
            "children": undefined,
            "file": "file.tsx",
            "path": "path",
          }
        `);
      });

      it("supports children", () => {
        expect(route("parent", "parent.tsx", [route("child", "child.tsx")]))
          .toMatchInlineSnapshot(`
          {
            "children": [
              {
                "children": undefined,
                "file": "child.tsx",
                "path": "child",
              },
            ],
            "file": "parent.tsx",
            "path": "parent",
          }
        `);
      });

      it("supports custom IDs", () => {
        expect(route("path", "file.tsx", { id: "custom-id" }))
          .toMatchInlineSnapshot(`
          {
            "children": undefined,
            "file": "file.tsx",
            "id": "custom-id",
            "path": "path",
          }
        `);
      });

      it("supports custom IDs with children", () => {
        expect(
          route("parent", "parent.tsx", { id: "custom-id" }, [
            route("child", "child.tsx"),
          ]),
        ).toMatchInlineSnapshot(`
          {
            "children": [
              {
                "children": undefined,
                "file": "child.tsx",
                "path": "child",
              },
            ],
            "file": "parent.tsx",
            "id": "custom-id",
            "path": "parent",
          }
        `);
      });

      it("supports case sensitive routes", () => {
        expect(route("path", "file.tsx", { caseSensitive: true }))
          .toMatchInlineSnapshot(`
          {
            "caseSensitive": true,
            "children": undefined,
            "file": "file.tsx",
            "path": "path",
          }
        `);
      });

      it("supports pathless index", () => {
        expect(route(null, "file.tsx", { index: true })).toMatchInlineSnapshot(`
          {
            "children": undefined,
            "file": "file.tsx",
            "index": true,
            "path": undefined,
          }
        `);
      });

      it("ignores unsupported options", () => {
        expect(
          // @ts-expect-error unsupportedOption
          route(null, "file.tsx", {
            index: true,
            unsupportedOption: 123,
          }),
        ).toMatchInlineSnapshot(`
          {
            "children": undefined,
            "file": "file.tsx",
            "index": true,
            "path": undefined,
          }
        `);
      });
    });

    describe("index", () => {
      it("supports basic routes", () => {
        expect(index("file.tsx")).toMatchInlineSnapshot(`
          {
            "file": "file.tsx",
            "index": true,
          }
        `);
      });

      it("supports custom IDs", () => {
        expect(index("file.tsx", { id: "custom-id" })).toMatchInlineSnapshot(`
          {
            "file": "file.tsx",
            "id": "custom-id",
            "index": true,
          }
        `);
      });

      it("ignores unsupported options", () => {
        expect(
          index("file.tsx", {
            id: "custom-id",
            // @ts-expect-error
            unsupportedOption: 123,
          }),
        ).toMatchInlineSnapshot(`
          {
            "file": "file.tsx",
            "id": "custom-id",
            "index": true,
          }
        `);
      });
    });

    describe("layout", () => {
      it("supports basic routes", () => {
        expect(layout("layout.tsx")).toMatchInlineSnapshot(`
          {
            "children": undefined,
            "file": "layout.tsx",
          }
        `);
      });

      it("supports children", () => {
        expect(layout("layout.tsx", [route("child", "child.tsx")]))
          .toMatchInlineSnapshot(`
          {
            "children": [
              {
                "children": undefined,
                "file": "child.tsx",
                "path": "child",
              },
            ],
            "file": "layout.tsx",
          }
        `);
      });

      it("supports custom IDs", () => {
        expect(layout("layout.tsx", { id: "custom-id" }))
          .toMatchInlineSnapshot(`
          {
            "children": undefined,
            "file": "layout.tsx",
            "id": "custom-id",
          }
        `);
      });

      it("supports custom IDs with children", () => {
        expect(
          layout("layout.tsx", { id: "custom-id" }, [
            route("child", "child.tsx"),
          ]),
        ).toMatchInlineSnapshot(`
          {
            "children": [
              {
                "children": undefined,
                "file": "child.tsx",
                "path": "child",
              },
            ],
            "file": "layout.tsx",
            "id": "custom-id",
          }
        `);
      });
    });

    describe("prefix", () => {
      it("adds a prefix to routes", () => {
        expect(prefix("prefix", [route("route", "routes/route.tsx")]))
          .toMatchInlineSnapshot(`
          [
            {
              "children": undefined,
              "file": "routes/route.tsx",
              "path": "prefix/route",
            },
          ]
        `);
      });

      it("adds a prefix to routes with a blank path", () => {
        expect(prefix("prefix", [route("", "routes/route.tsx")]))
          .toMatchInlineSnapshot(`
          [
            {
              "children": undefined,
              "file": "routes/route.tsx",
              "path": "prefix",
            },
          ]
        `);
      });

      it("adds a prefix with a trailing slash to routes", () => {
        expect(prefix("prefix/", [route("route", "routes/route.tsx")]))
          .toMatchInlineSnapshot(`
          [
            {
              "children": undefined,
              "file": "routes/route.tsx",
              "path": "prefix/route",
            },
          ]
        `);
      });

      it("adds a prefix to routes with leading slash", () => {
        expect(prefix("prefix", [route("/route", "routes/route.tsx")]))
          .toMatchInlineSnapshot(`
          [
            {
              "children": undefined,
              "file": "routes/route.tsx",
              "path": "prefix/route",
            },
          ]
        `);
      });

      it("adds a prefix with a trailing slash to routes with leading slash", () => {
        expect(prefix("prefix/", [route("/route", "routes/route.tsx")]))
          .toMatchInlineSnapshot(`
          [
            {
              "children": undefined,
              "file": "routes/route.tsx",
              "path": "prefix/route",
            },
          ]
        `);
      });

      it("adds a prefix to index routes", () => {
        expect(prefix("prefix", [index("routes/index.tsx")]))
          .toMatchInlineSnapshot(`
          [
            {
              "children": undefined,
              "file": "routes/index.tsx",
              "index": true,
              "path": "prefix",
            },
          ]
        `);
      });

      it("adds a prefix to children of layout routes", () => {
        expect(
          prefix("prefix", [
            layout("routes/layout.tsx", [route("route", "routes/route.tsx")]),
          ]),
        ).toMatchInlineSnapshot(`
          [
            {
              "children": [
                {
                  "children": undefined,
                  "file": "routes/route.tsx",
                  "path": "prefix/route",
                },
              ],
              "file": "routes/layout.tsx",
            },
          ]
        `);
      });

      it("adds a prefix to children of nested layout routes", () => {
        expect(
          prefix("prefix", [
            layout("routes/layout-1.tsx", [
              route("layout-1-child", "routes/layout-1-child.tsx"),
              layout("routes/layout-2.tsx", [
                route("layout-2-child", "routes/layout-2-child.tsx"),
                layout("routes/layout-3.tsx", [
                  route("layout-3-child", "routes/layout-3-child.tsx"),
                ]),
              ]),
            ]),
          ]),
        ).toMatchInlineSnapshot(`
          [
            {
              "children": [
                {
                  "children": undefined,
                  "file": "routes/layout-1-child.tsx",
                  "path": "prefix/layout-1-child",
                },
                {
                  "children": [
                    {
                      "children": undefined,
                      "file": "routes/layout-2-child.tsx",
                      "path": "prefix/layout-2-child",
                    },
                    {
                      "children": [
                        {
                          "children": undefined,
                          "file": "routes/layout-3-child.tsx",
                          "path": "prefix/layout-3-child",
                        },
                      ],
                      "file": "routes/layout-3.tsx",
                    },
                  ],
                  "file": "routes/layout-2.tsx",
                },
              ],
              "file": "routes/layout-1.tsx",
            },
          ]
        `);
      });
    });

    describe("relative", () => {
      it("supports relative routes", () => {
        let { route } = relative(path.join(process.cwd(), "/path/to/dirname"));
        expect(
          cleanPathsForSnapshot(
            route("parent", "nested/parent.tsx", [
              route("child", "nested/child.tsx", { id: "child" }),
            ]),
          ),
        ).toMatchInlineSnapshot(`
          {
            "children": [
              {
                "file": "{{CWD}}/path/to/dirname/nested/child.tsx",
                "id": "child",
                "path": "child",
              },
            ],
            "file": "{{CWD}}/path/to/dirname/nested/parent.tsx",
            "path": "parent",
          }
        `);
      });

      it("supports relative index routes", () => {
        let { index } = relative(path.join(process.cwd(), "/path/to/dirname"));
        expect(
          cleanPathsForSnapshot([
            index("nested/without-options.tsx"),
            index("nested/with-options.tsx", { id: "with-options" }),
          ]),
        ).toMatchInlineSnapshot(`
          [
            {
              "file": "{{CWD}}/path/to/dirname/nested/without-options.tsx",
              "index": true,
            },
            {
              "file": "{{CWD}}/path/to/dirname/nested/with-options.tsx",
              "id": "with-options",
              "index": true,
            },
          ]
        `);
      });

      it("supports relative layout routes", () => {
        let { layout } = relative(path.join(process.cwd(), "/path/to/dirname"));
        expect(
          cleanPathsForSnapshot(
            layout("nested/parent.tsx", [
              layout("nested/child.tsx", { id: "child" }),
            ]),
          ),
        ).toMatchInlineSnapshot(`
          {
            "children": [
              {
                "file": "{{CWD}}/path/to/dirname/nested/child.tsx",
                "id": "child",
              },
            ],
            "file": "{{CWD}}/path/to/dirname/nested/parent.tsx",
          }
        `);
      });

      it("provides passthrough for non-relative APIs", () => {
        let { prefix: relativePrefix } = relative("/path/to/dirname");
        expect(relativePrefix).toBe(prefix);
      });
    });
  });

  describe("configRoutesToRouteManifest", () => {
    it("preserves Object.prototype property names such as __proto__ and toString as own entries", () => {
      let manifest = configRoutesToRouteManifest("/app", [
        route("/ok", "routes/ok.tsx"),
        route("/to-string", "toString.tsx"),
        route("/constructor", "constructor.tsx"),
        route("/proto", "__proto__.tsx"),
      ]);

      expect(Object.keys(manifest)).toEqual([
        "routes/ok",
        "toString",
        "constructor",
        "__proto__",
      ]);
      expect(Object.hasOwn(manifest, "__proto__")).toBe(true);
      expect(Object.hasOwn(manifest, "toString")).toBe(true);
      expect(manifest["__proto__"]?.file).toBe("__proto__.tsx");
    });

    it("throws on duplicate __proto__ or toString route ids", () => {
      for (let dup of ["toString", "__proto__"]) {
        expect(() =>
          configRoutesToRouteManifest("/app", [
            route("/one", `${dup}.tsx`, { id: dup }),
            route("/two", `${dup}-2.tsx`, { id: dup }),
          ]),
        ).toThrow(`Unable to define routes with duplicate route id: "${dup}"`);
      }
    });
  });
});
