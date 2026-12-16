import fs from "node:fs/promises";
import path from "node:path";

import { expect } from "@playwright/test";
import tsx from "dedent";
import getPort from "get-port";

import * as Express from "./helpers/express";
import { test } from "./helpers/fixtures";
import * as Stream from "./helpers/stream";
import { viteMajorTemplates, getTemplates } from "./helpers/templates";
import { createEditor, test as viteTest, viteConfig } from "./helpers/vite.js";

test.describe.configure({ mode: "parallel" });

const templates = [
  ...viteMajorTemplates,
  ...getTemplates(["rsc-vite-framework"]),
];

test.use({
  files: {
    "app/routes/dotenv.tsx": tsx`
      import { useState, useEffect } from "react";
      import { useLoaderData } from "react-router";

      export const loader = () => {
        return {
          loaderContent: process.env.ENV_VAR_FROM_DOTENV_FILE,
        }
      }

      export default function DotenvRoute() {
        const { loaderContent } = useLoaderData();

        const [clientContent, setClientContent] = useState('');
        useEffect(() => {
          try {
            setClientContent("process.env.ENV_VAR_FROM_DOTENV_FILE shouldn't be available on the client, found: " + process.env.ENV_VAR_FROM_DOTENV_FILE);
          } catch (err) {
            setClientContent("process.env.ENV_VAR_FROM_DOTENV_FILE not available on the client, which is a good thing");
          }
        }, []);

        return <>
          <div data-dotenv-route-loader-content>{loaderContent}</div>
          <div data-dotenv-route-client-content>{clientContent}</div>
        </>
      }
    `,
  },
});

const envs = [
  { name: "default", path: ".env" },
  { name: "custom env dir", path: "custom-env-dir/.env" },
];

test.describe("Vite .env", () => {
  templates.forEach((template) => {
    test.describe(`template: ${template.displayName}`, () => {
      const isRsc = template.name.startsWith("rsc-");
      test.use({ template: template.name });
      envs.forEach((env) => {
        test(env.name, async ({ edit, $, page }) => {
          await edit({
            "server.mjs": isRsc ? Express.rsc() : Express.server(),
            ".env": `
              VITE_ENV_ROUTE=dotenv
              ENV_VAR_FROM_DOTENV_FILE=Content from ${env.path} file
            `,
            "app/routes.ts": (contents) => {
              if (template.name.startsWith("rsc-")) return contents;
              return tsx`
                import { type RouteConfig, route } from "@react-router/dev/routes";

                const routes: RouteConfig = [];
                if (import.meta.env.VITE_ENV_ROUTE === "dotenv") {
                  routes.push(route("dotenv", "routes/dotenv.tsx"));
                }

                export default routes
              `;
            },
          });
          await $("pnpm build");

          const port = await getPort();
          const url = `http://localhost:${port}`;

          const server = $("node server.mjs", {
            env: {
              PORT: String(port),
              HMR_PORT: String(await getPort()),
            },
          });
          await Stream.match(server.stdout, url);

          await page.goto(`${url}/dotenv`, { waitUntil: "networkidle" });
          expect(page.errors).toEqual([]);

          let loaderContent = page.locator(
            "[data-dotenv-route-loader-content]",
          );
          await expect(loaderContent).toHaveText(
            `Content from ${env.path} file`,
          );

          let clientContent = page.locator(
            "[data-dotenv-route-client-content]",
          );
          await expect(clientContent).toHaveText(
            "process.env.ENV_VAR_FROM_DOTENV_FILE not available on the client, which is a good thing",
          );

          expect(page.errors).toEqual([]);
        });
      });
    });
  });
});

test.describe("Vite .env when prerendering", () => {
  templates.forEach((template) => {
    test.describe(`template: ${template.displayName}`, () => {
      test.use({ template: template.name });

      test("uses the build mode's .env files", async ({ edit, $, cwd }) => {
        await edit({
          "react-router.config.ts": `export default { prerender: ["/"] };`,
          ".env.production": "RR_PRERENDER_TEST_LABEL=production\n",
          ".env.staging":
            "RR_PRERENDER_TEST_LABEL=staging\nRR_PRERENDER_TEST_STAGING_ONLY=yes\n",
          "app/routes.ts": tsx`
            import { type RouteConfig, index } from "@react-router/dev/routes";

            export default [index("routes/_index.tsx")] satisfies RouteConfig;
          `,
          "app/routes/_index.tsx": tsx`
            export const loader = () =>
              process.env.RR_PRERENDER_TEST_LABEL +
              "/" +
              process.env.RR_PRERENDER_TEST_STAGING_ONLY;

            export default function Index({ loaderData }) {
              return <div id="env">{loaderData}</div>;
            }
          `,
        });
        await $("pnpm build --mode staging");

        let html = await fs.readFile(
          path.join(cwd, "build/client/index.html"),
          "utf8",
        );
        expect(html).toContain(`<div id="env">staging/yes</div>`);
      });
    });
  });
});

viteTest.describe("Vite .env in dev", () => {
  templates.forEach((template) => {
    viteTest(
      `picks up edited .env values after restarting (${template.displayName})`,
      async ({ page, dev }) => {
        let { cwd, port } = await dev(
          async ({ port }) => ({
            "vite.config.js": await viteConfig.basic({
              port,
              templateName: template.name,
            }),
            ".env": "VITE_ENV_VAR=old\nENV_VAR_FROM_DOTENV_FILE=old\n",
            "app/routes.ts": tsx`
              import { type RouteConfig, index } from "@react-router/dev/routes";

              export default [index("routes/_index.tsx")] satisfies RouteConfig;
            `,
            "app/routes/_index.tsx": tsx`
              export const loader = () => process.env.ENV_VAR_FROM_DOTENV_FILE;

              export default function Index({ loaderData }) {
                return (
                  <div data-env>
                    {import.meta.env.VITE_ENV_VAR + "/" + loaderData}
                  </div>
                );
              }
            `,
          }),
          template.name,
        );
        let url = `http://localhost:${port}/`;

        await page.goto(url, { waitUntil: "networkidle" });
        await expect(page.locator("[data-env]")).toHaveText("old/old");

        // Vite restarts the dev server in the same process when `.env` changes
        let edit = createEditor(cwd);
        await edit(
          ".env",
          () => "VITE_ENV_VAR=new\nENV_VAR_FROM_DOTENV_FILE=new\n",
        );

        await expect(async () => {
          await page.goto(url, { waitUntil: "networkidle" });
          await expect(page.locator("[data-env]")).toHaveText("new/new");
        }).toPass({ timeout: 10_000 });
      },
    );
  });
});
