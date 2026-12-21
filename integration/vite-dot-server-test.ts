import { spawnSync } from "node:child_process";
import * as path from "node:path";
import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import stripAnsi from "strip-ansi";
import dedent from "dedent";

import type { Files } from "./helpers/vite.js";
import {
  test,
  createProject,
  grep,
  build,
  viteConfig,
  viteMajorTemplates,
} from "./helpers/vite.js";

test.describe.configure({ mode: "parallel" });

let serverOnlyModule = `
  export const serverOnly = "SERVER_ONLY";
  export default serverOnly;
`;

let tsconfig = (aliases: Record<string, string[]>) => `
  {
    "include": ["env.d.ts", "**/*.ts", "**/*.tsx"],
    "compilerOptions": {
      "lib": ["DOM", "DOM.Iterable", "ES2022"],
      "verbatimModuleSyntax": true,
      "esModuleInterop": true,
      "jsx": "react-jsx",
      "module": "ESNext",
      "moduleResolution": "Bundler",
      "resolveJsonModule": true,
      "target": "ES2022",
      "strict": true,
      "allowJs": true,
      "baseUrl": ".",
      "paths": ${JSON.stringify(aliases)},
      "noEmit": true
    }
  }
`;

test("Vite / dead-code elimination for server exports", async () => {
  let cwd = await createProject({
    "app/utils.server.ts": serverOnlyModule,
    "app/.server/utils.ts": serverOnlyModule,
    "app/routes/remove-server-exports-and-dce.tsx": `
      import fs from "node:fs";
      import { useLoaderData } from "react-router";

      import { serverOnly as serverOnlyFile } from "../utils.server";
      import { serverOnly as serverOnlyDir } from "../.server/utils";

      export const loader = () => {
        let contents = fs.readFileSync("server_only.txt");
        return { serverOnlyFile, serverOnlyDir, contents }
      }

      export const action = () => {
        let contents = fs.readFileSync("server_only.txt");
        console.log({ serverOnlyFile, serverOnlyDir, contents });
        return null;
      }

      export default function() {
        let { data } = useLoaderData<typeof loader>();
        return <pre>{JSON.stringify(data)}</pre>;
      }
    `,
  });
  let { status } = build({ cwd });
  expect(status).toBe(0);

  let lines = grep(
    path.join(cwd, "build/client"),
    /SERVER_ONLY|SERVER_ONLY|node:fs/,
  );
  expect(lines).toHaveLength(0);
});

test.describe("Vite / route / server-only module referenced by client", () => {
  let matrix = [
    { type: "file", path: "app/utils.server.ts", specifier: `~/utils.server` },
    { type: "dir", path: "app/.server/utils.ts", specifier: `~/.server/utils` },

    {
      type: "file alias",
      path: "app/utils.server.ts",
      specifier: `#dot-server-file`,
    },
    {
      type: "dir alias",
      path: "app/.server/utils.ts",
      specifier: `#dot-server-dir/utils`,
    },
  ];

  let cases = matrix.flatMap(({ type, path, specifier }) => [
    {
      name: `default import / .server ${type}`,
      path,
      specifier,
      route: `
        import serverOnly from "${specifier}";
        export default () => <h1>{serverOnly}</h1>;
      `,
    },
    {
      name: `named import / .server ${type}`,
      path,
      specifier,
      route: `
        import { serverOnly } from "${specifier}"
        export default () => <h1>{serverOnly}</h1>;
      `,
    },
    {
      name: `namespace import / .server ${type}`,
      path,
      specifier,
      route: `
        import * as utils from "${specifier}"
        export default () => <h1>{utils.serverOnly}</h1>;
      `,
    },
  ]);

  for (let { name, path, specifier, route } of cases) {
    test(name, async () => {
      let cwd = await createProject({
        "tsconfig.json": tsconfig({
          "~/*": ["app/*"],
          "#dot-server-file": ["app/utils.server.ts"],
          "#dot-server-dir/*": ["app/.server/*"],
        }),
        [path]: serverOnlyModule,
        "app/routes/_index.tsx": route,
      });
      let result = build({ cwd });
      let stderr = result.stderr.toString("utf8");
      [
        "Server-only module referenced by client",

        `    '${specifier}' imported by route 'app/routes/_index.tsx'`,

        "  React Router automatically removes server-code from these exports:",
        "    `loader`, `action`, `middleware`, `headers`",

        `  But other route exports in 'app/routes/_index.tsx' depend on '${specifier}'.`,

        "  See https://reactrouter.com/explanation/code-splitting#removal-of-server-code",
      ].forEach(expect(stderr).toMatch);
    });
  }
});

test.describe("Vite / non-route / server-only module referenced by client", () => {
  let matrix = [
    { type: "file", path: "app/utils.server.ts", specifier: `~/utils.server` },
    { type: "dir", path: "app/.server/utils.ts", specifier: `~/.server/utils` },
  ];

  let cases = matrix.flatMap(({ type, path, specifier }) => [
    {
      name: `default import / .server ${type}`,
      path,
      specifier,
      nonroute: `
        import serverOnly from "${specifier}";
        export const getServerOnly = () => serverOnly;
      `,
    },
    {
      name: `named import / .server ${type}`,
      path,
      specifier,
      nonroute: `
        import { serverOnly } from "${specifier}";
        export const getServerOnly = () => serverOnly;
      `,
    },
    {
      name: `namespace import / .server ${type}`,
      path,
      specifier,
      nonroute: `
        import * as utils from "${specifier}";
        export const getServerOnly = () => utils.serverOnly;
      `,
    },
  ]);

  for (let { name, path, specifier, nonroute } of cases) {
    test(name, async () => {
      let cwd = await createProject({
        [path]: serverOnlyModule,
        "app/reexport-server-only.ts": nonroute,
        "app/routes/_index.tsx": `
          import { serverOnly } from "~/reexport-server-only"
          export default () => <h1>{serverOnly}</h1>;
        `,
      });
      let result = build({ cwd });
      let stderr = stripAnsi(result.stderr.toString("utf8"));

      [
        `Server-only module referenced by client`,

        `    '${specifier}' imported by 'app/reexport-server-only.ts'`,

        "  See https://reactrouter.com/explanation/code-splitting#removal-of-server-code",
      ].forEach(expect(stderr).toMatch);
    });
  }
});

test.describe("Vite / server-only escape hatch", async () => {
  let files: Files = async ({ port }) => ({
    "vite.config.ts": dedent`
      import { reactRouter } from "@react-router/dev/vite";
      import { envOnlyMacros } from "vite-env-only";
      import tsconfigPaths from "vite-tsconfig-paths";

      export default {
        ${await viteConfig.server({ port })}
        plugins: [reactRouter(), envOnlyMacros(), tsconfigPaths()],
      }
    `,
    "app/utils.server.ts": serverOnlyModule,
    "app/.server/utils.ts": serverOnlyModule,
    "app/routes/_index.tsx": `
      import { serverOnly$ } from "vite-env-only/macros";

      import { serverOnly as serverOnlyFile } from "~/utils.server";
      import serverOnlyDir from "~/.server/utils";

      export const handle = {
        escapeHatch: serverOnly$(async () => {
          return { serverOnlyFile, serverOnlyDir };
        })
      }

      export default () => <h1 data-title>This should work</h1>;
    `,
  });

  test("vite dev", async ({ page, dev }) => {
    let { port } = await dev(files);

    await page.goto(`http://localhost:${port}/`, {
      waitUntil: "networkidle",
    });
    await expect(page.locator("[data-title]")).toHaveText("This should work");
    expect(page.errors).toEqual([]);
  });

  test("vite build + react-router-serve", async ({
    page,
    reactRouterServe,
  }) => {
    let { port, cwd } = await reactRouterServe(files);

    let lines = grep(path.join(cwd, "build/client"), /SERVER_ONLY/);
    expect(lines).toHaveLength(0);

    await page.goto(`http://localhost:${port}/`, {
      waitUntil: "networkidle",
    });
    await expect(page.locator("[data-title]")).toHaveText("This should work");
    expect(page.errors).toEqual([]);
  });
});

test.describe("Vite / server-only module imported by a Vitest test file", () => {
  let files = {
    "app/utils.server.ts": serverOnlyModule,
    "app/routes/_index.tsx": String.raw`
      import { serverOnly } from "../utils.server";

      export const loader = () => ({ serverOnly });

      export default () => <h1>Index</h1>;
    `,
    "app/actions/signup.ts": String.raw`
      import { serverOnly } from "../utils.server";

      export const signup = () => ({ serverOnly });
    `,
    "tests/setup.ts": String.raw`
      import { expect } from "vitest";
      import { serverOnly } from "../app/utils.server";

      expect(serverOnly).toBe("SERVER_ONLY");
    `,
    "tests/signup.test.ts": String.raw`
      import { expect, test } from "vitest";
      import { signup } from "../app/actions/signup";

      test("signup", () => {
        expect(signup()).toEqual({ serverOnly: "SERVER_ONLY" });
      });
    `,
  };

  let viteConfigWith = (extra: string) => String.raw`
    import { reactRouter } from "@react-router/dev/vite";

    export default {
      plugins: [reactRouter()],
      ${extra}
    };
  `;

  test("Vitest tests and setup files can import .server modules", async () => {
    let cwd = await createProject({
      ...files,
      "run-vitest.mjs": String.raw`
        import { createVitest } from "vitest/node";

        let vitest = await createVitest("test", { watch: false });
        try {
          await vitest.start();
        } finally {
          await vitest.close();
        }
      `,
      "vite.config.ts": viteConfigWith(
        `test: {
          environment: "jsdom",
          include: ["tests/**/*.test.ts"],
          setupFiles: ["./tests/setup.ts"],
        },`,
      ),
    });
    let result = spawnSync(process.argv[0], ["run-vitest.mjs"], {
      cwd,
      env: {
        ...process.env,
        VITEST: undefined,
        FORCE_COLOR: undefined,
        NO_COLOR: "1",
      },
      encoding: "utf8",
    });
    expect(result.error).toBeUndefined();
    let output = stripAnsi(result.stdout + result.stderr);
    expect(output).not.toMatch("Server-only module referenced by client");
    expect(result.status, output).toBe(0);
  });

  test("Vite dev still rejects client imports with VITEST set", async () => {
    let cwd = await createProject({
      "app/utils.server.ts": serverOnlyModule,
      "app/client.ts": String.raw`
        export { serverOnly } from "./utils.server";
      `,
      "vite.config.ts": viteConfigWith(""),
      "transform.mjs": String.raw`
        import { createServer } from "vite";

        let server = await createServer({
          server: { middlewareMode: true, ws: false, watch: null },
        });
        try {
          await server.transformRequest("/app/client.ts");
        } finally {
          await server.close();
        }
      `,
    });
    let result = spawnSync(process.argv[0], ["transform.mjs"], {
      cwd,
      env: {
        ...process.env,
        VITEST: "true",
        FORCE_COLOR: undefined,
        NO_COLOR: "1",
      },
      encoding: "utf8",
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toMatch("Server-only module referenced by client");
  });

  test("build with mode 'test' still rejects .server modules in client code", async () => {
    let cwd = await createProject({
      ...files,
      "app/routes/_index.tsx": String.raw`
        import { serverOnly } from "../utils.server";

        export default () => <h1>{serverOnly}</h1>;
      `,
      "vite.config.ts": viteConfigWith(`mode: "test",`),
    });
    let stderr = stripAnsi(
      build({ cwd, env: { VITEST: "true" } }).stderr.toString(),
    );
    expect(stderr).toMatch("Server-only module referenced by client");
  });
});

test.describe("Vite / client module resolution", () => {
  viteMajorTemplates.forEach(({ templateName, templateDisplayName }) => {
    test(`${templateDisplayName} / preserves plugin resolution results without resolving twice`, async () => {
      let cwd = await createProject(
        {
          "vite.config.ts": `
            import { writeFileSync } from "node:fs";
            import { reactRouter } from "@react-router/dev/vite";

            let resolutions = { "test:internal": 0, "test:external": 0 };
            export default {
              plugins: [
                reactRouter(),
                {
                  name: "custom-resolution",
                  enforce: "pre",
                  resolveId(id, importer, options) {
                    if (!(id in resolutions)) return;
                    if (!options.ssr) resolutions[id]++;
                    return {
                      id: id === "test:internal"
                        ? "\\0test:internal"
                        : "https://example.com/external.js",
                      external: id === "test:external",
                      moduleSideEffects: true,
                      meta: { customResolution: id },
                    };
                  },
                  load(id) {
                    if (id === "\\0test:internal") return 'export const message = "resolved";';
                  },
                  generateBundle(options, bundle) {
                    if (this.environment.name !== "client") return;
                    let internal = this.getModuleInfo("\\0test:internal");
                    let external = this.getModuleInfo("https://example.com/external.js");
                    writeFileSync("resolution-result.json", JSON.stringify({
                      resolutions,
                      internal: {
                        meta: internal.meta,
                        moduleSideEffects: internal.moduleSideEffects,
                      },
                      external: {
                        meta: external.meta,
                        imports: Object.values(bundle).flatMap((output) =>
                          output.type === "chunk" ? output.imports : [],
                        ).filter((id) => id === "https://example.com/external.js"),
                      },
                    }));
                  },
                },
              ],
            };
          `,
          "app/client.ts": `
            import { suffix } from "test:external";
            import { message } from "test:internal";
            export const content = message + suffix;
          `,
          "app/routes/_index.tsx": `
            import { content } from "../client";
            export default () => <h1>{content}</h1>;
          `,
        },
        templateName,
      );
      let { status, stderr } = build({ cwd });
      expect(status, stderr.toString()).toBe(0);
      expect(
        JSON.parse(
          readFileSync(path.join(cwd, "resolution-result.json"), "utf8"),
        ),
      ).toMatchObject({
        resolutions: { "test:internal": 1, "test:external": 1 },
        internal: {
          meta: { customResolution: "test:internal" },
          moduleSideEffects: true,
        },
        external: {
          meta: { customResolution: "test:external" },
          imports: ["https://example.com/external.js"],
        },
      });
      expect(
        grep(
          path.join(cwd, "build/client"),
          /https:\/\/example\.com\/external\.js/,
        ),
      ).toHaveLength(1);
    });
  });
});
