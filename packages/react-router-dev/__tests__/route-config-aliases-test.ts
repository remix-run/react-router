import fs from "node:fs/promises";
import os from "node:os";
import * as Path from "pathe";

import {
  createConfigLoader,
  loadConfig,
  type ConfigLoader,
} from "../config/config";
import * as Typegen from "../typegen";

async function writeFiles(
  root: string,
  files: Record<string, string>,
): Promise<void> {
  for (let [relPath, content] of Object.entries(files)) {
    let fullPath = Path.join(root, relPath);
    await fs.mkdir(Path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, "utf8");
  }
}

async function createTempApp(
  files: Record<string, string>,
): Promise<{ root: string; cleanup: () => Promise<void> }> {
  let root = Path.normalize(
    await fs.mkdtemp(Path.join(os.tmpdir(), "rr-route-aliases-")),
  );
  await writeFiles(root, {
    "package.json": JSON.stringify({ type: "module" }),
    "app/root.tsx": "export default function Root() { return null; }",
    ...files,
  });
  return {
    root,
    cleanup: () => fs.rm(root, { recursive: true, force: true }),
  };
}

describe("route config path aliases", () => {
  it("resolves tsconfig.json paths aliases, transitive aliases, index files, multiple targets, and .js -> .ts imports", async () => {
    let { root, cleanup } = await createTempApp({
      "tsconfig.json": `{
        // JSONC comments and trailing commas
        "compilerOptions": {
          "paths": {
            "~/*": ["./app/*"],
            "@shared/*": ["./missing-dir/*", "./shared/*"],
            "@constants": ["./app/constants.ts"],
          },
        },
      }`,
      "app/constants.ts": `export const DASHBOARD_PATH = "dashboard";`,
      "shared/route-ids.ts": `export const AUTH_ID = "feature-auth";`,
      "app/features/auth/routes.ts": `
        import { AUTH_ID } from "@shared/route-ids";
        export const authRoutes = [
          { path: "login", file: "features/auth/login.tsx", id: AUTH_ID },
        ];
      `,
      "app/features/dashboard/index.ts": `
        import { DASHBOARD_PATH } from "@constants";
        export const dashboardRoutes = [
          { path: DASHBOARD_PATH, file: "features/dashboard/page.tsx" },
        ];
      `,
      "app/routes.ts": `
        import { authRoutes } from "~/features/auth/routes.js";
        import { dashboardRoutes } from "~/features/dashboard";
        export default [...authRoutes, ...dashboardRoutes];
      `,
    });

    try {
      let result = await loadConfig({
        rootDirectory: root,
        mode: "development",
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.routes["feature-auth"]).toMatchObject({
        id: "feature-auth",
        path: "login",
        file: "features/auth/login.tsx",
      });
      expect(result.value.routes["features/dashboard/page"]).toMatchObject({
        path: "dashboard",
        file: "features/dashboard/page.tsx",
      });
    } finally {
      await cleanup();
    }
  });

  // eslint-disable-next-line no-template-curly-in-string
  it("resolves aliases from extended tsconfig files (including ${configDir}) and solution-style project references", async () => {
    let { root, cleanup } = await createTempApp({
      "tsconfig.base.json": `{
        /* shared base config */
        "compilerOptions": {
          "paths": {
            "~/*": ["\${configDir}/app/*"]
          }
        }
      }`,
      "tsconfig.app.json": JSON.stringify({
        extends: "./tsconfig.base.json",
        include: ["app"],
      }),
      "tsconfig.json": JSON.stringify({
        files: [],
        references: [{ path: "./tsconfig.app.json" }],
      }),
      "app/modules/blog.ts": `
        export const blogRoutes = [{ path: "blog", file: "routes/blog.tsx" }];
      `,
      "app/routes.ts": `
        import { blogRoutes } from "~/modules/blog";
        export default blogRoutes;
      `,
    });

    try {
      let result = await loadConfig({
        rootDirectory: root,
        mode: "development",
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.routes["routes/blog"]).toMatchObject({
        path: "blog",
        file: "routes/blog.tsx",
      });
    } finally {
      await cleanup();
    }
  });

  it("resolves aliases in jsconfig.json and with compilerOptions.baseUrl while keeping package.json #imports working", async () => {
    let { root, cleanup } = await createTempApp({
      "package.json": JSON.stringify({
        type: "module",
        imports: {
          "#pkg-routes": "./app/pkg-routes.ts",
        },
      }),
      "jsconfig.json": JSON.stringify({
        compilerOptions: {
          baseUrl: ".",
          paths: {
            "~/*": ["app/*"],
          },
        },
      }),
      "app/pkg-routes.ts": `export const pkgRoutes = [{ path: "pkg", file: "routes/pkg.tsx" }];`,
      "app/base-routes.ts": `export const baseRoutes = [{ path: "base", file: "routes/base.tsx" }];`,
      "app/alias-routes.ts": `export const aliasRoutes = [{ path: "alias", file: "routes/alias.tsx" }];`,
      "app/routes.ts": `
        import { pkgRoutes } from "#pkg-routes";
        import { baseRoutes } from "app/base-routes";
        import { aliasRoutes } from "~/alias-routes";
        export default [...pkgRoutes, ...baseRoutes, ...aliasRoutes];
      `,
    });

    try {
      let result = await loadConfig({
        rootDirectory: root,
        mode: "development",
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(Object.keys(result.value.routes)).toEqual(
        expect.arrayContaining([
          "root",
          "routes/pkg",
          "routes/base",
          "routes/alias",
        ]),
      );
    } finally {
      await cleanup();
    }
  });

  it("resolves aliases in react-router.config.ts as well", async () => {
    let { root, cleanup } = await createTempApp({
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          paths: { "~/*": ["./app/*"] },
        },
      }),
      "app/config-values.ts": `export const BASENAME = "/aliased-base";`,
      "react-router.config.ts": `
        import { BASENAME } from "~/config-values";
        export default { basename: BASENAME };
      `,
      "app/routes.ts": `export default [{ index: true, file: "routes/home.tsx" }];`,
    });

    try {
      let result = await loadConfig({
        rootDirectory: root,
        mode: "development",
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.basename).toBe("/aliased-base");
    } finally {
      await cleanup();
    }
  });

  it("supports Vite resolve.alias (object and array with string/RegExp) and gives resolve.alias precedence over tsconfig paths", async () => {
    let { root, cleanup } = await createTempApp({
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          paths: {
            "@override/*": ["./from-tsconfig/*"],
          },
        },
      }),
      "from-tsconfig/routes.ts": `export const r = [{ path: "from-tsconfig", file: "routes/ts.tsx" }];`,
      "from-vite/routes.ts": `export const r = [{ path: "from-vite", file: "routes/vite.tsx" }];`,
      "regex-target/feature.ts": `export const regexRoutes = [{ path: "regex", file: "routes/regex.tsx" }];`,
      "app/routes.ts": `
        import { r } from "@override/routes";
        import { regexRoutes } from "@re/feature";
        export default [...r, ...regexRoutes];
      `,
    });

    try {
      // Object form
      let objResult = await loadConfig({
        rootDirectory: root,
        mode: "development",
        viteResolve: {
          alias: {
            "@override": Path.join(root, "from-vite"),
            "@re": Path.join(root, "regex-target"),
          },
        },
      });
      expect(objResult.ok).toBe(true);
      if (!objResult.ok) throw new Error(objResult.error);
      expect(objResult.value.routes["routes/vite"]).toMatchObject({
        path: "from-vite",
      });
      expect(objResult.value.routes["routes/regex"]).toMatchObject({
        path: "regex",
      });

      // Array form with string + RegExp
      let arrResult = await loadConfig({
        rootDirectory: root,
        mode: "development",
        viteResolve: {
          alias: [
            { find: "@override", replacement: Path.join(root, "from-vite") },
            {
              find: /^@re\/(.*)/,
              replacement: `${Path.join(root, "regex-target")}/$1`,
            },
          ],
        },
      });
      expect(arrResult.ok).toBe(true);
      if (!arrResult.ok) throw new Error(arrResult.error);
      expect(arrResult.value.routes["routes/vite"]).toMatchObject({
        path: "from-vite",
      });
      expect(arrResult.value.routes["routes/regex"]).toMatchObject({
        path: "regex",
      });
    } finally {
      await cleanup();
    }
  });

  it("reports a clear error when an aliased import target does not exist", async () => {
    let { root, cleanup } = await createTempApp({
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          paths: { "~/*": ["./app/*"] },
        },
      }),
      "app/routes.ts": `
        import { missing } from "~/does-not-exist";
        export default missing;
      `,
    });

    try {
      await expect(
        loadConfig({ rootDirectory: root, mode: "development" }),
      ).rejects.toThrow(/Route config in "routes\.ts" is invalid\./);
    } finally {
      await cleanup();
    }
  });

  it("reloads watched config when transitive aliased files (inside and outside app/) or tsconfig.json change", async () => {
    let { root, cleanup } = await createTempApp({
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          paths: {
            "~/*": ["./app/*"],
            "@ext/*": ["./external-a/*"],
          },
        },
      }),
      "app/internal-routes.ts": `
        import { extPath } from "@ext/paths";
        export const routes = [{ path: extPath, file: "routes/page.tsx" }];
      `,
      "external-a/paths.ts": `export const extPath = "initial-ext";`,
      "external-b/paths.ts": `export const extPath = "from-external-b";`,
      "app/routes.ts": `
        import { routes } from "~/internal-routes";
        export default routes;
      `,
    });

    let loader: Awaited<ReturnType<typeof createConfigLoader>> | undefined;
    try {
      loader = await createConfigLoader({
        rootDirectory: root,
        mode: "development",
        watch: true,
      });

      let initial = await loader.getConfig();
      expect(initial.ok).toBe(true);
      if (!initial.ok) return;
      expect(initial.value.routes["routes/page"]?.path).toBe("initial-ext");

      let nextChange = () =>
        new Promise<Parameters<Parameters<ConfigLoader["onChange"]>[0]>[0]>(
          (resolve, reject) => {
            let timer = setTimeout(
              () => reject(new Error("Timed out waiting for config change")),
              8000,
            );
            let unsub = loader!.onChange((event) => {
              clearTimeout(timer);
              unsub();
              resolve(event);
            });
          },
        );

      // Register listener first so chokidar initializes and finishes ready scan
      let firstChangePromise = nextChange();
      await new Promise((r) => setTimeout(r, 250));

      // 1. Edit aliased file outside appDirectory
      await fs.writeFile(
        Path.join(root, "external-a/paths.ts"),
        `export const extPath = "updated-ext";`,
      );
      let change1 = await firstChangePromise;
      expect(change1.result.ok).toBe(true);
      expect(change1.routeConfigChanged).toBe(true);
      expect(change1.routeConfigCodeChanged).toBe(true);
      expect(change1.result.value?.routes["routes/page"]?.path).toBe(
        "updated-ext",
      );

      // 2. Edit transitive aliased file inside appDirectory
      let secondChangePromise = nextChange();
      await fs.writeFile(
        Path.join(root, "app/internal-routes.ts"),
        `
          import { extPath } from "@ext/paths";
          export const routes = [{ path: extPath + "-v2", file: "routes/page.tsx" }];
        `,
      );
      let change2 = await secondChangePromise;
      expect(change2.result.ok).toBe(true);
      expect(change2.routeConfigChanged).toBe(true);
      expect(change2.routeConfigCodeChanged).toBe(true);
      expect(change2.result.value?.routes["routes/page"]?.path).toBe(
        "updated-ext-v2",
      );

      // 3. Edit tsconfig.json to point @ext/* to ./external-b/*
      let thirdChangePromise = nextChange();
      await fs.writeFile(
        Path.join(root, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            paths: {
              "~/*": ["./app/*"],
              "@ext/*": ["./external-b/*"],
            },
          },
        }),
      );
      let change3 = await thirdChangePromise;
      expect(change3.result.ok).toBe(true);
      expect(change3.routeConfigChanged).toBe(true);
      expect(change3.result.value?.routes["routes/page"]?.path).toBe(
        "from-external-b-v2",
      );
    } finally {
      await loader?.close();
      await cleanup();
    }
  });

  it("supports Typegen.run when routes.ts uses tsconfig paths and Vite resolve.alias", async () => {
    let { root, cleanup } = await createTempApp({
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          paths: { "~/*": ["./app/*"] },
        },
      }),
      "app/feature-routes.ts": `
        export const featureRoutes = [{ path: "products/:id", file: "routes/product.tsx" }];
      `,
      "extra/admin-routes.ts": `
        export const adminRoutes = [{ path: "admin", file: "routes/admin.tsx" }];
      `,
      "app/routes/product.tsx":
        "export default function Product() { return null; }",
      "app/routes/admin.tsx":
        "export default function Admin() { return null; }",
      "app/routes.ts": `
        import { featureRoutes } from "~/feature-routes";
        import { adminRoutes } from "@extra/admin-routes";
        export default [...featureRoutes, ...adminRoutes];
      `,
    });

    try {
      await Typegen.run(root, {
        mode: "production",
        rsc: false,
        viteResolve: {
          alias: { "@extra": Path.join(root, "extra") },
        },
      });
      let generated = await fs.readFile(
        Path.join(root, ".react-router/types/+routes.ts"),
        "utf8",
      );
      expect(generated).toContain('"/products/:id"');
      expect(generated).toContain('"/admin"');
    } finally {
      await cleanup();
    }
  });
});
