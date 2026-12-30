import fs from "node:fs/promises";
import path from "node:path";

import { expect } from "@playwright/test";
import dedent from "dedent";

import {
  viteConfig,
  test,
  type TemplateName,
  type Files,
  reactRouterConfig,
  viteMajorTemplates,
} from "./helpers/vite.js";

const tsx = dedent;

test.describe.configure({ mode: "parallel" });

const fixtures = [
  {
    templateName: "vite-7-template",
  },
  {
    templateName: "vite-8-template",
  },
  {
    templateName: "rsc-vite-framework",
  },
] as const satisfies ReadonlyArray<{
  templateName: TemplateName;
}>;

test.describe("Vite dev", () => {
  for (const { templateName } of fixtures) {
    test.describe(`template: ${templateName}`, () => {
      const files: Files = async ({ port }) => ({
        "vite.config.ts": await viteConfig.basic({
          port,
          templateName,
          mdx: true,
        }),
        "app/root.tsx": tsx`
          import { Links, Meta, Outlet, Scripts } from "react-router";

          export default function Root() {
            return (
              <html lang="en">
                <head>
                  <Meta />
                  <Links />
                </head>
                <body>
                  <div id="content">
                    <h1>Root</h1>
                    <Outlet />
                  </div>
                  <Scripts />
                </body>
              </html>
            );
          }
        `,
        "app/routes/_index.tsx": tsx`
          export default function IndexRoute() {
            return (
              <div id="index">
                <h2 data-title>Index</h2>
                <input />
                <p data-hmr>HMR updated: no</p>
              </div>
            );
          }
        `,
        "app/routes/deferred-loader-data.tsx": tsx`
          import { Suspense } from "react";
          import { Await, useLoaderData } from "react-router";

          export function loader() {
            let deferred = new Promise((resolve) => {
              setTimeout(() => resolve(true), 1000)
            });
            return { deferred };
          }

          export default function IndexRoute() {
            const { deferred } = useLoaderData<typeof loader>();

            return (
              <div id="index">
                <Suspense fallback={<p data-defer>Defer finished: no</p>}>
                  <Await resolve={deferred}>{() => <p data-defer>Defer finished: yes</p>}</Await>
                </Suspense>
              </div>
            );
          }
        `,
        "app/routes/set-cookies.tsx": tsx`
          import type { LoaderFunction } from "react-router";

          export const loader: LoaderFunction = () => {
            const headers = new Headers();

            headers.append(
              "Set-Cookie",
              "first=one; Domain=localhost; Path=/; SameSite=Lax"
            );

            headers.append(
              "Set-Cookie",
              "second=two; Domain=localhost; Path=/; SameSite=Lax"
            );

            headers.append(
              "Set-Cookie",
              "third=three; Domain=localhost; Path=/; SameSite=Lax"
            );

            headers.set("location", "http://localhost:${port}/get-cookies");

            const response = new Response(null, {
              headers,
              status: 302,
            });

            return response;
          };
        `,
        "app/routes/get-cookies.tsx": tsx`
          import { useLoaderData, type LoaderFunctionArgs } from "react-router";

          export const loader = ({ request }: LoaderFunctionArgs) => ({
            cookies: request.headers.get("Cookie")
          });

          export default function IndexRoute() {
            const { cookies } = useLoaderData<typeof loader>();

            return (
              <div id="get-cookies">
                <h2 data-title>Get Cookies</h2>
                <p data-cookies>{cookies}</p>
              </div>
            );
          }
        `,
        "app/routes/jsx.jsx": tsx`
          export default function JsxRoute() {
            return (
              <div id="jsx">
                <p data-hmr>HMR updated: no</p>
              </div>
            );
          }
        `,
        "app/routes/mdx.mdx": tsx`
          import { useLoaderData } from "react-router";

          export const loader = () => {
            return {
              content: "MDX route content from loader",
            }
          }

          export function MdxComponent() {
            const { content } = useLoaderData();
            return <div data-mdx-route>{content}</div>
          }

          ## MDX Route

          <MdxComponent />
        `,
        ...(!templateName.includes("rsc")
          ? {
              ".env": `
                ENV_VAR_FROM_DOTENV_FILE=Content from .env file
              `,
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
            }
          : {}),
        "app/routes/error-stacktrace.tsx": tsx`
          import { Link, useLocation, type LoaderFunction, type MetaFunction } from "react-router";

          export const loader: LoaderFunction = ({ request }) => {
            if (request.url.includes("crash-loader")) {
              throw new Error("crash-loader");
            }
            return null;
          };

          export default function TestRoute() {
            const location = useLocation();

            if (import.meta.env.SSR && location.search.includes("crash-server-render")) {
              throw new Error("crash-server-render");
            }

            return (
              <div>
                <ul>
                  {["crash-loader", "crash-server-render"].map(
                    (v) => (
                      <li key={v}>
                        <Link to={"/?" + v}>{v}</Link>
                      </li>
                    )
                  )}
                </ul>
              </div>
            );
          }
        `,
        "app/routes/known-route-exports.tsx": tsx`
          import { useMatches } from "react-router";

          export const meta = () => [{
            title: "HMR meta: 0"
          }]

          export const links = () => [{
            rel: "icon",
            href: "/favicon.ico",
            type: "image/png",
            "data-link": "HMR links: 0",
          }]

          export const handle = {
            data: "HMR handle: 0"
          };

          export default function TestRoute() {
            const matches = useMatches();

            return (
              <div id="known-route-export-hmr">
                <input />
                <p data-hmr>HMR component: 0</p>
                <p data-handle>{matches[1].handle.data}</p>
              </div>
            );
          }
        `,
      });

      test("renders matching routes with HMR", async ({ dev, page }) => {
        const { cwd, port } = await dev(files, templateName);

        await page.goto(`http://localhost:${port}/`, {
          waitUntil: "networkidle",
        });

        // Ensure no errors on page load
        expect(page.errors).toEqual([]);

        await expect(page.locator("#index [data-title]")).toHaveText("Index");

        let hmrStatus = page.locator("#index [data-hmr]");
        await expect(hmrStatus).toHaveText("HMR updated: no");

        let input = page.locator("#index input");
        await expect(input).toBeVisible();
        await input.type("stateful");

        let indexRouteContents = await fs.readFile(
          path.join(cwd, "app/routes/_index.tsx"),
          "utf8",
        );
        await fs.writeFile(
          path.join(cwd, "app/routes/_index.tsx"),
          indexRouteContents.replace("HMR updated: no", "HMR updated: yes"),
          "utf8",
        );
        await page.waitForLoadState("networkidle");
        await expect(hmrStatus).toHaveText("HMR updated: yes");
        await expect(input).toHaveValue("stateful");

        // Ensure no errors after HMR
        expect(page.errors).toEqual([]);
      });

      test("deferred loader data", async ({ dev, page }) => {
        test.fixme(
          templateName.includes("rsc"),
          "RSC doesn't support Await component",
        );

        const { port } = await dev(files, templateName);
        await page.goto(`http://localhost:${port}/deferred-loader-data`, {
          waitUntil: "networkidle",
        });

        // Ensure no errors on page load
        expect(page.errors).toEqual([]);

        await expect(page.locator("#index [data-defer]")).toHaveText(
          "Defer finished: yes",
        );
        // Ensure no errors after deferred rendering
        expect(page.errors).toEqual([]);
      });

      test("handles multiple set-cookie headers", async ({ dev, page }) => {
        const { port } = await dev(files, templateName);

        await page.goto(`http://localhost:${port}/set-cookies`, {
          waitUntil: "networkidle",
        });

        expect(page.errors).toEqual([]);

        // Ensure we redirected
        expect(new URL(page.url()).pathname).toBe("/get-cookies");

        await expect(page.locator("#get-cookies [data-cookies]")).toHaveText(
          "first=one; second=two; third=three",
        );
      });

      test("handles JSX in .jsx file without React import", async ({
        dev,
        page,
      }) => {
        const { cwd, port } = await dev(files, templateName);

        await page.goto(`http://localhost:${port}/jsx`, {
          waitUntil: "networkidle",
        });
        expect(page.errors).toEqual([]);

        let hmrStatus = page.locator("#jsx [data-hmr]");
        await expect(hmrStatus).toHaveText("HMR updated: no");

        let indexRouteContents = await fs.readFile(
          path.join(cwd, "app/routes/jsx.jsx"),
          "utf8",
        );
        await fs.writeFile(
          path.join(cwd, "app/routes/jsx.jsx"),
          indexRouteContents.replace("HMR updated: no", "HMR updated: yes"),
          "utf8",
        );
        await page.waitForLoadState("networkidle");
        await expect(hmrStatus).toHaveText("HMR updated: yes");

        expect(page.errors).toEqual([]);
      });

      test("handles MDX routes", async ({ dev, page }) => {
        const { port } = await dev(files, templateName);
        await page.goto(`http://localhost:${port}/mdx`, {
          waitUntil: "networkidle",
        });
        expect(page.errors).toEqual([]);

        let mdxContent = page.locator("[data-mdx-route]");
        await expect(mdxContent).toHaveText("MDX route content from loader");

        expect(page.errors).toEqual([]);
      });

      test("loads .env file", async ({ dev, page }) => {
        test.fixme(
          templateName.includes("rsc"),
          "RSC Framework Mode doesn't load .env files",
        );

        const { port } = await dev(files, templateName);

        await page.goto(`http://localhost:${port}/dotenv`, {
          waitUntil: "networkidle",
        });
        expect(page.errors).toEqual([]);

        let loaderContent = page.locator("[data-dotenv-route-loader-content]");
        await expect(loaderContent).toHaveText("Content from .env file");

        let clientContent = page.locator("[data-dotenv-route-client-content]");
        await expect(clientContent).toHaveText(
          "process.env.ENV_VAR_FROM_DOTENV_FILE not available on the client, which is a good thing",
        );

        expect(page.errors).toEqual([]);
      });

      test("request errors map to original source code", async ({
        dev,
        page,
      }) => {
        test.fixme(
          templateName.includes("rsc"),
          "Investigate this for RSC Framework Mode",
        );

        const { port } = await dev(files, templateName);

        await page.goto(
          `http://localhost:${port}/error-stacktrace?crash-server-render`,
        );
        await expect(page.locator("main")).toContainText(
          "Error: crash-server-render",
        );
        await expect(page.locator("main")).toContainText(
          "error-stacktrace.tsx:14:11",
        );

        await page.goto(
          `http://localhost:${port}/error-stacktrace?crash-loader`,
        );
        await expect(page.locator("main")).toContainText("Error: crash-loader");
        await expect(page.locator("main")).toContainText(
          "error-stacktrace.tsx:5:11",
        );
      });

      test("handle known route exports with HMR", async ({ dev, page }) => {
        test.fixme(
          templateName.includes("rsc"),
          "Investigate why this is failing in RSC Framework Mode",
        );

        const { cwd, port } = await dev(files, templateName);

        await page.goto(`http://localhost:${port}/known-route-exports`, {
          waitUntil: "networkidle",
        });
        expect(page.errors).toEqual([]);

        // file editing utils
        let filepath = path.join(cwd, "app/routes/known-route-exports.tsx");
        let filedata = await fs.readFile(filepath, "utf8");
        async function editFile(edit: (data: string) => string) {
          filedata = edit(filedata);
          await fs.writeFile(filepath, filedata, "utf8");
        }

        // verify input state is preserved after each update
        let input = page.locator("input");
        await input.type("stateful");
        await expect(input).toHaveValue("stateful");

        // component
        await editFile((data) =>
          data.replace("HMR component: 0", "HMR component: 1"),
        );
        await expect(page.locator("[data-hmr]")).toHaveText("HMR component: 1");
        await expect(input).toHaveValue("stateful");

        // handle
        await editFile((data) =>
          data.replace("HMR handle: 0", "HMR handle: 1"),
        );
        await expect(page.locator("[data-handle]")).toHaveText("HMR handle: 1");
        await expect(input).toHaveValue("stateful");

        // meta
        await editFile((data) => data.replace("HMR meta: 0", "HMR meta: 1"));
        await expect(page).toHaveTitle("HMR meta: 1");
        await expect(input).toHaveValue("stateful");

        // links
        await editFile((data) => data.replace("HMR links: 0", "HMR links: 1"));
        await expect(page.locator("[data-link]")).toHaveAttribute(
          "data-link",
          "HMR links: 1",
        );

        expect(page.errors).toEqual([]);
      });
    });
  }

  test("does not prebundle RSC server-only route imports in the client optimizer", async ({
    page,
    dev,
  }) => {
    let files: Files = async ({ port }) => ({
      "react-router.config.ts": reactRouterConfig({
        future: { unstable_optimizeDeps: true },
      }),
      "vite.config.ts": await viteConfig.basic({
        port,
        templateName: "rsc-vite-framework",
      }),
      "app/routes/_index.tsx": tsx`
        import { readServerSecret } from "rsc-server-only-package";

        export async function loader() {
          return { secret: readServerSecret() };
        }

        export default function IndexRoute() {
          return <h1 data-route>Index route</h1>;
        }
      `,
      "node_modules/rsc-server-only-package/package.json": JSON.stringify({
        name: "rsc-server-only-package",
        version: "1.0.0",
        type: "module",
        main: "index.js",
      }),
      "node_modules/rsc-server-only-package/index.js": tsx`
        export function readServerSecret() {
          return "server-only";
        }
      `,
    });

    let { cwd, port } = await dev(files, "rsc-vite-framework");

    await page.goto(`http://localhost:${port}/`);
    await expect(page.locator("[data-route]")).toHaveText("Index route");

    let metadataPath = path.join(cwd, "node_modules/.vite/deps/_metadata.json");

    await expect
      .poll(async () => {
        try {
          return await fs.readFile(metadataPath, "utf8");
        } catch {
          return "";
        }
      })
      .not.toBe("");

    let clientDeps = [
      await fs.readFile(metadataPath, "utf8"),
      ...(await fs.readdir(path.dirname(metadataPath))),
    ].join("\n");

    expect(clientDeps).not.toMatch(/rsc[-_]server[-_]only[-_]package/);
  });

  for (let { templateName } of viteMajorTemplates) {
    test(`${templateName} does not register SSR-only route imports as client dependencies when collecting critical CSS`, async ({
      page,
      dev,
    }) => {
      let files: Files = async ({ port }) => ({
        "vite.config.ts": await viteConfig.basic({ port, templateName }),
        "app/routes/_index.tsx": tsx`
          import { useLoaderData } from "react-router";
          import { readServerSecret } from "ssr-only-package";
          import { label } from "ui-package";

          export function loader() {
            return { secret: readServerSecret() };
          }

          export default function IndexRoute() {
            let { secret } = useLoaderData();
            return <h1 data-route>{label(secret)}</h1>;
          }
        `,
        "node_modules/ssr-only-package/package.json": JSON.stringify({
          name: "ssr-only-package",
          version: "1.0.0",
          type: "module",
          main: "index.js",
        }),
        "node_modules/ssr-only-package/index.js": tsx`
          export function readServerSecret() {
            return "server-only";
          }
        `,
        "node_modules/ui-package/package.json": JSON.stringify({
          name: "ui-package",
          version: "1.0.0",
          type: "module",
          main: "index.js",
        }),
        "node_modules/ui-package/index.js": tsx`
          export function label(text) {
            return "Label: " + text;
          }
        `,
      });

      let { cwd, port } = await dev(files, templateName);

      // Collect critical CSS before the browser loads any client module. The
      // browser then makes the client optimizer discover `ui-package`, so once
      // that is optimized, anything the CSS collection registered is too.
      let documentResponse = await fetch(`http://localhost:${port}/`);
      expect(documentResponse.status).toBe(200);
      await documentResponse.text();
      let cssResponse = await fetch(
        `http://localhost:${port}/@react-router/critical.css?pathname=/`,
      );
      expect(cssResponse.status).toBe(200);
      await cssResponse.text();

      await page.goto(`http://localhost:${port}/`);
      await expect(page.locator("[data-route]")).toHaveText(
        "Label: server-only",
      );

      let depsDirectory = path.join(cwd, "node_modules/.vite/deps");
      let readClientDeps = async () => {
        try {
          return [
            await fs.readFile(
              path.join(depsDirectory, "_metadata.json"),
              "utf8",
            ),
            ...(await fs.readdir(depsDirectory)),
          ].join("\n");
        } catch {
          return "";
        }
      };

      await expect.poll(readClientDeps).toMatch(/ui[-_]package/);
      expect(await readClientDeps()).not.toMatch(/ssr[-_]only[-_]package/);
    });

    test(`${templateName} lazily loads server route modules on demand in dev`, async ({
      page,
      dev,
    }) => {
      let files: Files = async ({ port }) => ({
        "vite.config.ts": await viteConfig.basic({ port, templateName }),
        "app/routes/_index.tsx": tsx`
          export default function IndexRoute() {
            return <h1 data-route>Index route</h1>;
          }
        `,
        "app/routes/lazy-target.tsx": tsx`
          import fs from "node:fs";
          import path from "node:path";
          import { useLoaderData } from "react-router";

          fs.writeFileSync(
            path.join(process.cwd(), ".lazy-target-evaluated"),
            "evaluated",
          );

          export function loader() {
            return { message: "loaded on demand" };
          }

          export default function LazyTargetRoute() {
            let { message } = useLoaderData<typeof loader>();
            return <h1 data-route>{message}</h1>;
          }
        `,
      });

      let { cwd, port } = await dev(files, templateName);
      let markerPath = path.join(cwd, ".lazy-target-evaluated");

      await page.goto(`http://localhost:${port}/`);
      await expect(page.locator("[data-route]")).toHaveText("Index route");

      await expect(fs.access(markerPath)).rejects.toThrow();

      await page.goto(`http://localhost:${port}/lazy-target`);
      await expect(page.locator("[data-route]")).toHaveText("loaded on demand");
      expect(await fs.readFile(markerPath, "utf8")).toBe("evaluated");
    });
  }
});
