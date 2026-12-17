import fs from "node:fs";
import os from "node:os";
import * as Path from "pathe";

import {
  findNearestTsconfig,
  isFileIncludedInTsconfig,
  loadTsconfig,
  parseJsonc,
  resolveTsconfigPathCandidates,
} from "../vite/tsconfig-paths";

describe("tsconfig-paths", () => {
  describe("parseJsonc", () => {
    it("parses JSON with line comments, block comments, BOM, and trailing commas", () => {
      let input = `\uFEFF{
        // single-line comment
        "compilerOptions": {
          /* multi-line
             comment */
          "paths": {
            "~/*": ["./app/*",], // inline comment
            "@url": ["https://example.com/a/*"],
          },
        },
      }`;

      expect(parseJsonc(input)).toEqual({
        compilerOptions: {
          paths: {
            "~/*": ["./app/*"],
            "@url": ["https://example.com/a/*"],
          },
        },
      });
    });

    it("preserves comment-like and comma-like tokens inside strings with escapes", () => {
      let input = `{
        "a": "hello // not a comment /* still not */",
        "b": "escaped \\"quote\\" and trailing, }",
        "c": "backslash at end \\\\",
      }`;

      expect(parseJsonc(input)).toEqual({
        a: "hello // not a comment /* still not */",
        b: 'escaped "quote" and trailing, }',
        c: "backslash at end \\",
      });
    });
  });

  describe("loadTsconfig & findNearestTsconfig", () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = Path.normalize(
        fs.mkdtempSync(Path.join(os.tmpdir(), "rr-tsconfig-paths-")),
      );
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    // eslint-disable-next-line no-template-curly-in-string
    it("resolves extends chains, array extends, ${configDir}, and pathsBasePath", () => {
      fs.mkdirSync(Path.join(tmpDir, "config"), { recursive: true });
      fs.mkdirSync(Path.join(tmpDir, "apps/web"), { recursive: true });

      fs.writeFileSync(
        Path.join(tmpDir, "config/tsconfig.first.json"),
        `{
          // base paths
          "compilerOptions": {
            "paths": {
              "@first/*": ["./first/*"],
              "@cfg/*": ["\${configDir}/local/*"],
            }
          }
        }`,
      );
      fs.writeFileSync(
        Path.join(tmpDir, "config/tsconfig.second.json"),
        JSON.stringify({
          compilerOptions: {
            baseUrl: "../shared-base",
          },
        }),
      );
      fs.writeFileSync(
        Path.join(tmpDir, "apps/web/tsconfig.json"),
        JSON.stringify({
          extends: [
            "../../config/tsconfig.first",
            "../../config/tsconfig.second.json",
          ],
        }),
      );

      let loaded = loadTsconfig(Path.join(tmpDir, "apps/web/tsconfig.json"));
      expect(loaded).not.toBeNull();
      expect(loaded?.paths).toEqual({
        "@first/*": ["./first/*"],
        "@cfg/*": [`${tmpDir}/apps/web/local/*`],
      });
      expect(loaded?.pathsBasePath).toBe(Path.join(tmpDir, "config"));
      expect(loaded?.baseUrl).toBe(Path.join(tmpDir, "shared-base"));
      expect(loaded?.configFiles).toEqual(
        expect.arrayContaining([
          Path.join(tmpDir, "apps/web/tsconfig.json"),
          Path.join(tmpDir, "config/tsconfig.first.json"),
          Path.join(tmpDir, "config/tsconfig.second.json"),
        ]),
      );
    });

    it("replaces parent paths when child defines its own paths", () => {
      fs.writeFileSync(
        Path.join(tmpDir, "tsconfig.base.json"),
        JSON.stringify({
          compilerOptions: {
            paths: { "@base/*": ["./base/*"] },
          },
        }),
      );
      fs.writeFileSync(
        Path.join(tmpDir, "tsconfig.json"),
        JSON.stringify({
          extends: "./tsconfig.base.json",
          compilerOptions: {
            paths: { "~/*": ["./app/*"] },
          },
        }),
      );

      let loaded = loadTsconfig(Path.join(tmpDir, "tsconfig.json"));
      expect(loaded?.paths).toEqual({ "~/*": ["./app/*"] });
      expect(loaded?.pathsBasePath).toBe(tmpDir);
    });

    it("handles circular extends without infinite recursion", () => {
      fs.writeFileSync(
        Path.join(tmpDir, "tsconfig.a.json"),
        JSON.stringify({
          extends: "./tsconfig.b.json",
          compilerOptions: { paths: { "~/*": ["./app/*"] } },
        }),
      );
      fs.writeFileSync(
        Path.join(tmpDir, "tsconfig.b.json"),
        JSON.stringify({
          extends: "./tsconfig.a.json",
        }),
      );

      let loaded = loadTsconfig(Path.join(tmpDir, "tsconfig.a.json"));
      expect(loaded?.paths).toEqual({ "~/*": ["./app/*"] });
    });

    it("resolves project references (both file and directory paths)", () => {
      fs.mkdirSync(Path.join(tmpDir, "packages/ui"), { recursive: true });
      fs.writeFileSync(
        Path.join(tmpDir, "tsconfig.app.json"),
        JSON.stringify({ include: ["app"] }),
      );
      fs.writeFileSync(
        Path.join(tmpDir, "packages/ui/tsconfig.json"),
        JSON.stringify({ include: ["src"] }),
      );
      fs.writeFileSync(
        Path.join(tmpDir, "tsconfig.json"),
        JSON.stringify({
          files: [],
          references: [
            { path: "./tsconfig.app.json" },
            { path: "./packages/ui" },
          ],
        }),
      );

      let loaded = loadTsconfig(Path.join(tmpDir, "tsconfig.json"));
      expect(loaded?.references).toEqual([
        Path.join(tmpDir, "tsconfig.app.json"),
        Path.join(tmpDir, "packages/ui/tsconfig.json"),
      ]);
    });

    it("finds nearest tsconfig.json and falls back to jsconfig.json", () => {
      let nestedDir = Path.join(tmpDir, "app/features/auth");
      fs.mkdirSync(nestedDir, { recursive: true });
      fs.writeFileSync(Path.join(tmpDir, "jsconfig.json"), "{}");

      expect(findNearestTsconfig(nestedDir)).toBe(
        Path.join(tmpDir, "jsconfig.json"),
      );

      fs.writeFileSync(Path.join(tmpDir, "tsconfig.json"), "{}");
      expect(findNearestTsconfig(nestedDir)).toBe(
        Path.join(tmpDir, "tsconfig.json"),
      );
    });
  });

  describe("resolveTsconfigPathCandidates", () => {
    const config = {
      configPath: "/project/tsconfig.json",
      configDir: "/project",
      pathsBasePath: "/project",
      paths: {
        "*": ["./catch-all/*"],
        "~/*": ["./app/*"],
        "~/special/*": ["./special-app/*", "./fallback-app/*"],
        "~/exact": ["./app/exact-file.ts"],
        "@*/routes": ["./features/*/routes.ts"],
      },
      configFiles: ["/project/tsconfig.json"],
    };

    it("prioritizes exact matches over wildcards", () => {
      expect(resolveTsconfigPathCandidates("~/exact", config)).toEqual([
        "/project/app/exact-file.ts",
      ]);
    });

    it("prioritizes longest prefix among wildcard matches and preserves multiple targets", () => {
      expect(resolveTsconfigPathCandidates("~/special/foo", config)).toEqual([
        "/project/special-app/foo",
        "/project/fallback-app/foo",
      ]);
      expect(resolveTsconfigPathCandidates("~/other/foo", config)).toEqual([
        "/project/app/other/foo",
      ]);
    });

    it("supports wildcards with both prefix and suffix", () => {
      expect(resolveTsconfigPathCandidates("@auth/routes", config)).toEqual([
        "/project/features/auth/routes.ts",
      ]);
    });

    it("requires non-empty wildcard match (matching TypeScript)", () => {
      let noCatchAll = {
        ...config,
        paths: { "~/*": ["./app/*"] },
      };
      expect(resolveTsconfigPathCandidates("~/", noCatchAll)).toEqual([]);
    });

    it("includes baseUrl fallback for bare specifiers but skips #imports and Node builtins", () => {
      let withBaseUrl = {
        ...config,
        paths: undefined,
        baseUrl: "/project/src",
      };
      expect(
        resolveTsconfigPathCandidates("utils/routes", withBaseUrl),
      ).toEqual(["/project/src/utils/routes"]);
      expect(resolveTsconfigPathCandidates("#subpath", withBaseUrl)).toEqual(
        [],
      );
      expect(resolveTsconfigPathCandidates("node:path", withBaseUrl)).toEqual(
        [],
      );
      expect(resolveTsconfigPathCandidates("fs", withBaseUrl)).toEqual([]);
    });
  });

  describe("isFileIncludedInTsconfig", () => {
    it("treats files: [] without include as matching no files", () => {
      let config = {
        configPath: "/project/tsconfig.json",
        configDir: "/project",
        files: [],
        configFiles: ["/project/tsconfig.json"],
      };
      expect(isFileIncludedInTsconfig("/project/app/routes.ts", config)).toBe(
        false,
      );
    });

    it("matches directory includes and respects exclude", () => {
      let config = {
        configPath: "/project/tsconfig.app.json",
        configDir: "/project",
        include: ["/project/app"],
        exclude: ["/project/app/generated"],
        configFiles: ["/project/tsconfig.app.json"],
      };
      expect(isFileIncludedInTsconfig("/project/app/routes.ts", config)).toBe(
        true,
      );
      expect(
        isFileIncludedInTsconfig("/project/app/features/auth.ts", config),
      ).toBe(true);
      expect(
        isFileIncludedInTsconfig("/project/app/generated/x.ts", config),
      ).toBe(false);
      expect(isFileIncludedInTsconfig("/project/vite.config.ts", config)).toBe(
        false,
      );
    });

    it("always includes files explicitly listed in files even when excluded", () => {
      let config = {
        configPath: "/project/tsconfig.json",
        configDir: "/project",
        files: ["/project/excluded/special.ts"],
        include: ["/project/app/**/*"],
        exclude: ["/project/excluded"],
        configFiles: ["/project/tsconfig.json"],
      };
      expect(
        isFileIncludedInTsconfig("/project/excluded/special.ts", config),
      ).toBe(true);
      expect(
        isFileIncludedInTsconfig("/project/excluded/other.ts", config),
      ).toBe(false);
    });
  });
});
