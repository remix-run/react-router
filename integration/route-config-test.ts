import fs from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";

import {
  type Files,
  createProject,
  build,
  test,
  viteConfig,
  createEditor,
  viteMajorTemplates,
} from "./helpers/vite.js";

const js = String.raw;

test.describe.configure({ mode: "parallel" });

test.describe("route config", () => {
  viteMajorTemplates.forEach(({ templateName, templateDisplayName }) => {
    test.describe(templateDisplayName, () => {
      // Skip everywhere except chromium
      test.skip(({ browserName }) => browserName !== "chromium");

      test("fails the build if route config is missing", async () => {
        let cwd = await createProject({}, templateName);
        await fs.rm(path.join(cwd, "app/routes.ts"));
        let buildResult = build({ cwd });
        expect(buildResult.status).toBe(1);
        expect(buildResult.stderr.toString()).toContain(
          'Route config file not found at "app/routes.ts"',
        );
      });

      test("fails the build if route config is invalid", async () => {
        let cwd = await createProject(
          { "app/routes.ts": `export default INVALID(` },
          templateName,
        );
        let buildResult = build({ cwd });
        expect(buildResult.status).toBe(1);
        expect(buildResult.stderr.toString()).toContain(
          'Route config in "routes.ts" is invalid.',
        );
      });

      test("fails the dev process if route config is initially invalid", async ({
        dev,
      }) => {
        let files: Files = async ({ port }) => ({
          "vite.config.js": await viteConfig.basic({ port }),
          "app/routes.ts": `export default INVALID(`,
        });
        let devError: Error | undefined;
        try {
          await dev(files);
        } catch (error: any) {
          devError = error;
        }
        expect(devError?.toString()).toContain(
          'Route config in "routes.ts" is invalid.',
        );
      });

      test("supports correcting an invalid route config", async ({
        page,
        dev,
      }) => {
        let files: Files = async ({ port }) => ({
          "vite.config.js": await viteConfig.basic({ port }),
          "app/routes.ts": js`
            import { type RouteConfig, index } from "@react-router/dev/routes";

            export default [
              index("test-route-1.tsx"),
            ] satisfies RouteConfig;
          `,
          "app/test-route-1.tsx": `
            export default () => <div data-test-route>Test route 1</div>
          `,
          "app/test-route-2.tsx": `
            export default () => <div data-test-route>Test route 2</div>
          `,
        });
        let { cwd, port } = await dev(files);

        await page.goto(`http://localhost:${port}/`, {
          waitUntil: "networkidle",
        });
        await expect(page.locator("[data-test-route]")).toHaveText(
          "Test route 1",
        );

        let edit = createEditor(cwd);

        // Make config invalid
        await edit("app/routes.ts", (contents) => contents + "INVALID");

        // Ensure dev server is still running with old config + HMR
        await edit("app/test-route-1.tsx", (contents) =>
          contents.replace("Test route 1", "Test route 1 updated"),
        );
        await expect(page.locator("[data-test-route]")).toHaveText(
          "Test route 1 updated",
        );

        // Fix config with new route
        await edit("app/routes.ts", (contents) =>
          contents
            .replace("INVALID", "")
            .replace("test-route-1", "test-route-2"),
        );

        await expect(async () => {
          // Reload to pick up new route for current path
          await page.reload();
          await expect(page.locator("[data-test-route]")).toHaveText(
            "Test route 2",
          );
        }).toPass();
      });

      test("supports correcting an invalid route config module graph", async ({
        page,
        dev,
      }) => {
        let files: Files = async ({ port }) => ({
          "vite.config.js": await viteConfig.basic({ port }),
          "app/routes.ts": js`
            export { default } from "./actual-routes";
          `,
          "app/actual-routes.ts": js`
            import { type RouteConfig, index } from "@react-router/dev/routes";

            export default [
              index("test-route-1.tsx"),
            ] satisfies RouteConfig;
          `,
          "app/test-route-1.tsx": `
            export default () => <div data-test-route>Test route 1</div>
          `,
          "app/test-route-2.tsx": `
            export default () => <div data-test-route>Test route 2</div>
          `,
        });
        let { cwd, port } = await dev(files);

        await page.goto(`http://localhost:${port}/`, {
          waitUntil: "networkidle",
        });
        await expect(page.locator("[data-test-route]")).toHaveText(
          "Test route 1",
        );

        let edit = createEditor(cwd);

        // Make config invalid
        await edit("app/actual-routes.ts", (contents) => contents + "INVALID");

        // Ensure dev server is still running with old config + HMR
        await edit("app/test-route-1.tsx", (contents) =>
          contents.replace("Test route 1", "Test route 1 updated"),
        );
        await expect(page.locator("[data-test-route]")).toHaveText(
          "Test route 1 updated",
        );

        // Fix config with new route
        await edit("app/actual-routes.ts", (contents) =>
          contents
            .replace("INVALID", "")
            .replace("test-route-1", "test-route-2"),
        );

        await expect(async () => {
          // Reload to pick up new route for current path
          await page.reload();
          await expect(page.locator("[data-test-route]")).toHaveText(
            "Test route 2",
          );
        }).toPass();
      });

      test("supports correcting a missing route config", async ({
        page,
        dev,
      }) => {
        let files: Files = async ({ port }) => ({
          "vite.config.js": await viteConfig.basic({ port }),
          "app/routes.ts": js`
            import { type RouteConfig, index } from "@react-router/dev/routes";

            export default [
              index("test-route-1.tsx"),
            ] satisfies RouteConfig;
          `,
          "app/test-route-1.tsx": js`
            export default () => <div data-test-route>Test route 1</div>
          `,
          "app/test-route-2.tsx": js`
            export default () => <div data-test-route>Test route 2</div>
          `,
        });
        let { cwd, port } = await dev(files);

        await page.goto(`http://localhost:${port}/`, {
          waitUntil: "networkidle",
        });
        await expect(page.locator("[data-test-route]")).toHaveText(
          "Test route 1",
        );

        let edit = createEditor(cwd);

        let INVALID_FILENAME = "app/routes.ts.oops";

        // Rename config to make it missing
        await fs.rename(
          path.join(cwd, "app/routes.ts"),
          path.join(cwd, INVALID_FILENAME),
        );

        // Ensure dev server is still running with old config + HMR
        await edit("app/test-route-1.tsx", (contents) =>
          contents.replace("Test route 1", "Test route 1 updated"),
        );
        await expect(page.locator("[data-test-route]")).toHaveText(
          "Test route 1 updated",
        );

        // Add new route
        await edit(INVALID_FILENAME, (contents) =>
          contents.replace("test-route-1", "test-route-2"),
        );

        // Rename config to bring it back
        await fs.rename(
          path.join(cwd, INVALID_FILENAME),
          path.join(cwd, "app/routes.ts"),
        );

        await expect(async () => {
          // Reload to pick up new route for current path
          await page.reload({ waitUntil: "networkidle" });
          await expect(page.locator("[data-test-route]")).toHaveText(
            "Test route 2",
          );
        }).toPass();
      });

      test("supports absolute route file paths", async ({ page, dev }) => {
        let files: Files = async ({ port }) => ({
          "vite.config.js": await viteConfig.basic({ port }),
          "app/routes.ts": js`
            import path from "node:path";
            import { type RouteConfig, index } from "@react-router/dev/routes";

            export default [
              index(path.resolve(import.meta.dirname, "test-route.tsx")),
            ] satisfies RouteConfig;
          `,
          "app/test-route.tsx": `
            export default () => <div data-test-route>Test route</div>
          `,
        });
        let { port } = await dev(files);

        await page.goto(`http://localhost:${port}/`, {
          waitUntil: "networkidle",
        });
        await expect(page.locator("[data-test-route]")).toHaveText(
          "Test route",
        );
      });

      test("builds when routes.ts uses tsconfig.json paths aliases and transitive imports", async () => {
        let cwd = await createProject(
          {
            "tsconfig.base.json": `{
              // JSONC base config with trailing comma
              "compilerOptions": {
                "paths": {
                  "~/*": ["./app/*"],
                  "@shared/*": ["./shared/*"],
                },
              },
            }`,
            "tsconfig.json": `{
              "extends": "./tsconfig.base.json",
              "include": ["env.d.ts", "**/*.ts", "**/*.tsx", ".react-router/types/**/*"],
              "compilerOptions": {
                "lib": ["DOM", "DOM.Iterable", "ES2022"],
                "jsx": "react-jsx",
                "noEmit": true,
              },
            }`,
            "shared/route-ids.ts": js`
              export const AUTH_ROUTE_ID = "aliased-auth-route";
            `,
            "app/features/auth/routes.ts": js`
              import { route } from "@react-router/dev/routes";
              import { AUTH_ROUTE_ID } from "@shared/route-ids";

              export const authRoutes = [
                route("login", "features/auth/login.tsx", { id: AUTH_ROUTE_ID }),
              ];
            `,
            "app/features/auth/login.tsx": js`
              export default function Login() {
                return <div>Aliased Login Route</div>;
              }
            `,
            "app/features/dashboard/index.ts": js`
              import { route } from "@react-router/dev/routes";

              export const dashboardRoutes = [
                route("dashboard", "features/dashboard/page.tsx"),
              ];
            `,
            "app/features/dashboard/page.tsx": js`
              export default function Dashboard() {
                return <div>Aliased Dashboard Route</div>;
              }
            `,
            "app/routes.ts": js`
              import { type RouteConfig } from "@react-router/dev/routes";
              import { authRoutes } from "~/features/auth/routes";
              import { dashboardRoutes } from "~/features/dashboard";

              export default [
                ...authRoutes,
                ...dashboardRoutes,
              ] satisfies RouteConfig;
            `,
          },
          templateName,
        );

        let buildResult = build({ cwd });
        expect(buildResult.stderr.toString()).toBe("");
        expect(buildResult.status).toBe(0);

        let serverBuild = await fs.readFile(
          path.join(cwd, "build/server/index.js"),
          "utf8",
        );
        expect(serverBuild).toContain("aliased-auth-route");
        expect(serverBuild).toContain("Aliased Login Route");
        expect(serverBuild).toContain("Aliased Dashboard Route");
      });

      test("builds when routes.ts uses Vite resolve.alias", async () => {
        let cwd = await createProject(
          {
            "vite.config.ts": js`
              import path from "node:path";
              import { defineConfig } from "vite";
              import { reactRouter } from "@react-router/dev/vite";

              export default defineConfig({
                resolve: {
                  alias: [
                    {
                      find: "@custom",
                      replacement: path.resolve(import.meta.dirname, "custom-routes"),
                    },
                    {
                      find: /^@regex\/(.*)/,
                      replacement: path.resolve(import.meta.dirname, "regex-routes/$1"),
                    },
                  ],
                },
                plugins: [reactRouter()],
              });
            `,
            "custom-routes/billing.ts": js`
              import { route } from "@react-router/dev/routes";

              export const billingRoutes = [
                route("billing", "routes/billing.tsx"),
              ];
            `,
            "regex-routes/settings.ts": js`
              import { route } from "@react-router/dev/routes";

              export const settingsRoutes = [
                route("settings", "routes/settings.tsx"),
              ];
            `,
            "app/routes/billing.tsx": js`
              export default function Billing() {
                return <div>Billing Route</div>;
              }
            `,
            "app/routes/settings.tsx": js`
              export default function Settings() {
                return <div>Settings Route</div>;
              }
            `,
            "app/routes.ts": js`
              import { type RouteConfig } from "@react-router/dev/routes";
              import { billingRoutes } from "@custom/billing";
              import { settingsRoutes } from "@regex/settings";

              export default [
                ...billingRoutes,
                ...settingsRoutes,
              ] satisfies RouteConfig;
            `,
          },
          templateName,
        );

        let buildResult = build({ cwd });
        expect(buildResult.stderr.toString()).toBe("");
        expect(buildResult.status).toBe(0);

        let serverBuild = await fs.readFile(
          path.join(cwd, "build/server/index.js"),
          "utf8",
        );
        expect(serverBuild).toContain("Billing Route");
        expect(serverBuild).toContain("Settings Route");
      });

      test("fails the build with a clear error when routes.ts imports a missing path alias", async () => {
        let cwd = await createProject(
          {
            "app/routes.ts": js`
              import { missing } from "~/does-not-exist";
              export default missing;
            `,
          },
          templateName,
        );

        let buildResult = build({ cwd });
        expect(buildResult.status).toBe(1);
        expect(buildResult.stderr.toString()).toContain(
          'Route config in "routes.ts" is invalid.',
        );
      });
    });
  });

  test.describe("RSC Framework", () => {
    test.skip(({ browserName }) => browserName !== "chromium");

    test("builds when routes.ts uses tsconfig.json paths and Vite resolve.alias", async () => {
      let cwd = await createProject(
        {
          "vite.config.ts": js`
            import path from "node:path";
            import { defineConfig } from "vite";
            import { unstable_reactRouterRSC as reactRouterRSC } from "@react-router/dev/vite";
            import react from "@vitejs/plugin-react";
            import rsc from "@vitejs/plugin-rsc";

            export default defineConfig({
              resolve: {
                alias: {
                  "@rsc-alias": path.resolve(import.meta.dirname, "rsc-extra"),
                },
              },
              plugins: [
                // @ts-ignore
                reactRouterRSC({ __runningWithinTheReactRouterMonoRepo: true }),
                react(),
                rsc(),
              ],
            });
          `,
          "app/feature-routes.ts": js`
            import { route } from "@react-router/dev/routes";

            export const featureRoutes = [
              route("rsc-tsconfig", "routes/rsc-tsconfig.tsx"),
            ];
          `,
          "rsc-extra/extra-routes.ts": js`
            import { route } from "@react-router/dev/routes";

            export const extraRoutes = [
              route("rsc-alias", "routes/rsc-alias.tsx"),
            ];
          `,
          "app/routes/rsc-tsconfig.tsx": js`
            export function ServerComponent() {
              return <div>RSC Tsconfig Route</div>;
            }
          `,
          "app/routes/rsc-alias.tsx": js`
            export function ServerComponent() {
              return <div>RSC Alias Route</div>;
            }
          `,
          "app/routes.ts": js`
            import { type RouteConfig } from "@react-router/dev/routes";
            import { featureRoutes } from "~/feature-routes";
            import { extraRoutes } from "@rsc-alias/extra-routes";

            export default [
              ...featureRoutes,
              ...extraRoutes,
            ] satisfies RouteConfig;
          `,
        },
        "rsc-vite-framework",
      );

      let buildResult = build({ cwd });
      expect(buildResult.status).toBe(0);

      let serverBuild = await fs.readFile(
        path.join(cwd, "build/server/index.js"),
        "utf8",
      );
      expect(serverBuild).toContain('"routes/rsc-tsconfig"');
      expect(serverBuild).toContain('"routes/rsc-alias"');
    });
  });
});
