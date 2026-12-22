import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { createRequestHandler } from "react-router";
import type { ServerBuild } from "react-router";

import {
  createAppFixture,
  createFixture,
  css,
  js,
} from "./helpers/create-fixture.js";
import type { Fixture, AppFixture } from "./helpers/create-fixture.js";
import { PlaywrightFixture } from "./helpers/playwright-fixture.js";
import {
  createProject,
  build,
  reactRouterConfig,
  viteBuild,
} from "./helpers/vite.js";

test.describe("SPA Mode", () => {
  let fixture: Fixture;
  let appFixture: AppFixture;

  test("direct vite build exits after SPA prerendering", async () => {
    let cwd = await createProject(
      {
        "react-router.config.ts": reactRouterConfig({ ssr: false }),
      },
      "vite-8-template",
    );
    let result = viteBuild({ cwd });
    let output =
      (result.stdout?.toString("utf8") ?? "") +
      (result.stderr?.toString("utf8") ?? "");

    if (
      (result.error as NodeJS.ErrnoException | null | undefined)?.code ===
      "ETIMEDOUT"
    ) {
      throw new Error(`VITE_BUILD_DID_NOT_EXIT\n${output}`);
    }

    expect(result.error, output).toBeFalsy();
    expect(result.status, output).toBe(0);
  });

  [true, false].forEach((splitRouteModules) => {
    test.describe(`splitRouteModules: ${splitRouteModules}`, () => {
      test.describe("custom builds", () => {
        test.describe("build errors", () => {
          let createApiOnlyProject = () =>
            createProject({
              "react-router.config.ts": reactRouterConfig({
                ssr: "unstable_api-only",
                splitRouteModules,
              }),
              "app/routes/api.tsx": String.raw`
                export async function loader() {
                  return { message: "hello" };
                }

                export async function action() {
                  return { ok: true };
                }

                export async function clientLoader() {
                  return { message: "CLIENT_LOADER" };
                }

                export async function clientAction() {
                  return { ok: "CLIENT_ACTION" };
                }

                export function ErrorBoundary() {
                  return "ERROR_UI_ONLY";
                }

                export function HydrateFallback() {
                  return "HYDRATE_UI_ONLY";
                }

                export default function Component() {
                  return "UI_ONLY";
                }
              `,
            });

          test("preserves server loaders and actions in an API-only server build", async () => {
            let cwd = await createApiOnlyProject();

            let result = build({ cwd });
            expect(result.status).toBe(0);
            let serverBuildPath = path.join(cwd, "build/server/index.js");
            expect(fs.existsSync(serverBuildPath)).toBe(true);
            let serverBuild = fs.readFileSync(serverBuildPath, "utf8");
            expect(serverBuild).toContain("hello");
            expect(serverBuild).not.toContain("UI_ONLY");
            expect(serverBuild).not.toContain("CLIENT_LOADER");
            expect(serverBuild).not.toContain("CLIENT_ACTION");

            let clientAssetsPath = path.join(cwd, "build/client/assets");
            let clientAssets = fs.readdirSync(clientAssetsPath);
            expect(
              clientAssets.some((asset) =>
                fs
                  .readFileSync(path.join(clientAssetsPath, asset), "utf8")
                  .includes("CLIENT_LOADER"),
              ),
            ).toBe(true);
            expect(
              clientAssets.some((asset) =>
                fs
                  .readFileSync(path.join(clientAssetsPath, asset), "utf8")
                  .includes("CLIENT_ACTION"),
              ),
            ).toBe(true);
          });

          test("does not handle document requests in API-only mode", async () => {
            let cwd = await createApiOnlyProject();

            let result = build({ cwd });
            expect(result.status).toBe(0);
            let serverBuildPath = path.join(cwd, "build/server/index.js");
            let serverBuild = (await import(serverBuildPath)) as ServerBuild;
            let response = await createRequestHandler(serverBuild)(
              new Request("http://localhost/api"),
            );
            expect(response.status).toBe(404);
          });

          test("errors on server-only exports", async () => {
            let cwd = await createProject({
              "react-router.config.ts": reactRouterConfig({
                ssr: false,
                splitRouteModules,
              }),
              "app/routes/invalid-exports.tsx": String.raw`
              // Invalid exports
              export function headers() {}
              export function loader() {}
              export function action() {}

              // Valid exports
              export function clientLoader() {}
              export function clientAction() {}
              export default function Component() {}
            `,
            });
            let result = build({ cwd });
            let stderr = result.stderr.toString("utf8");
            expect(stderr).toMatch(
              "SPA Mode: 3 invalid route export(s) in `routes/invalid-exports.tsx`: " +
                "`headers`, `loader`, `action`. See https://reactrouter.com/how-to/spa " +
                "for more information.",
            );
          });

          test("allows loader in root route", async () => {
            let cwd = await createProject({
              "react-router.config.ts": reactRouterConfig({
                ssr: false,
                splitRouteModules,
              }),
              "app/root.tsx": String.raw`
                // Invalid exports
                export function headers() {}
                export function action() {}

                // Valid exports
                export function loader() {}
                export function clientLoader() {}
                export function clientAction() {}
                export default function Component() {}
              `,
              "app/routes/_index.tsx": String.raw`
                // Valid exports
                export function clientLoader() {}
                export function clientAction() {}
                export default function Component() {}
              `,
            });
            let result = build({ cwd });
            let stderr = result.stderr.toString("utf8");
            expect(stderr).toMatch(
              "SPA Mode: 2 invalid route export(s) in `root.tsx`: `headers`, `action`. " +
                "See https://reactrouter.com/how-to/spa for more information.",
            );
          });

          test("errors on HydrateFallback export from non-root route", async () => {
            let cwd = await createProject({
              "react-router.config.ts": reactRouterConfig({
                ssr: false,
                splitRouteModules,
              }),
              "app/routes/invalid-exports.tsx": String.raw`
              // Invalid exports
              export function HydrateFallback() {}

              // Valid exports
              export function clientLoader() {}
              export function clientAction() {}
              export default function Component() {}
            `,
            });
            let result = build({ cwd });
            let stderr = result.stderr.toString("utf8");
            expect(stderr).toMatch(
              "SPA Mode: Invalid `HydrateFallback` export found in `routes/invalid-exports.tsx`. " +
                "`HydrateFallback` is only permitted on the root route in SPA Mode. " +
                "See https://reactrouter.com/how-to/spa for more information.",
            );
          });

          test("errors on a non-200 status from entry.server.tsx", async () => {
            let cwd = await createProject({
              "react-router.config.ts": reactRouterConfig({
                ssr: false,
                splitRouteModules,
              }),
              "app/entry.server.tsx": js`
              import { ServerRouter } from "react-router";
              import { renderToString } from "react-dom/server";

              export default function handleRequest(
                request,
                responseStatusCode,
                responseHeaders,
                remixContext
              ) {
                const html = renderToString(
                  <ServerRouter context={remixContext} url={request.url} />
                );
                return new Response(html, {
                  headers: { "Content-Type": "text/html" },
                  status: 500,
                });
              }
            `,
              "app/root.tsx": js`
              import { Links, Meta, Outlet, Scripts } from "react-router";

              export default function Root() {
                return (
                  <html lang="en">
                    <head>
                      <Meta />
                      <Links />
                    </head>
                    <body>
                      <Outlet />
                      <Scripts />
                    </body>
                  </html>
                );
              }

              export function HydrateFallback() {
                return (
                  <html lang="en">
                    <head>
                      <Meta />
                      <Links />
                    </head>
                    <body>
                      <h1>Loading...</h1>
                      <Scripts />
                    </body>
                  </html>
                );
              }
            `,
            });
            let result = build({ cwd });
            let stderr = result.stderr.toString("utf8");
            expect(stderr).toMatch(
              "SPA Mode: Received a 500 status code from `entry.server.tsx` while " +
                "prerendering your SPA Fallback HTML file.",
            );
            expect(stderr).toMatch("<h1>Loading...</h1>");
          });

          test("errors if you do not include <Scripts> in your root <HydrateFallback>", async () => {
            let cwd = await createProject({
              "react-router.config.ts": reactRouterConfig({
                ssr: false,
                splitRouteModules,
              }),
              "app/root.tsx": String.raw`
              export function HydrateFallback() {
                return <h1>Loading</h1>
              }
            `,
            });
            let result = build({ cwd });
            let stderr = result.stderr.toString("utf8");
            expect(stderr).toMatch(
              "SPA Mode: Did you forget to include `<Scripts/>` in your root route? " +
                "Your pre-rendered HTML cannot hydrate without `<Scripts />`.",
            );
          });
        });

        test("prepends DOCTYPE to HTML in the default entry.server.tsx", async () => {
          let fixture = await createFixture({
            spaMode: true,
            files: {
              "react-router.config.ts": reactRouterConfig({
                ssr: false,
                splitRouteModules,
              }),
              "app/root.tsx": js`
                import { Outlet, Scripts } from "react-router";

                export default function Root() {
                  return (
                    <html lang="en">
                      <head></head>
                      <body>
                        <h1 data-root>Root</h1>
                        <Scripts />
                      </body>
                    </html>
                  );
                }

                export function HydrateFallback() {
                  return (
                    <html lang="en">
                      <head></head>
                      <body>
                        <h1 data-loading>Loading SPA...</h1>
                        <Scripts />
                      </body>
                    </html>
                  );
                }
              `,
            },
          });
          let res = await fixture.requestDocument("/");
          expect(await res.text()).toMatch(/^<!DOCTYPE html><html lang="en">/);
        });

        test("Ignores build-time headers at runtime", async () => {
          let fixture = await createFixture({
            files: {
              "react-router.config.ts": reactRouterConfig({
                splitRouteModules,
              }),
              "app/root.tsx": js`
                import { Outlet, Scripts } from "react-router";

                export default function Root() {
                  return (
                    <html lang="en">
                      <head></head>
                      <body>
                        <h1 data-root>Root</h1>
                        <Scripts />
                      </body>
                    </html>
                  );
                }
              `,
            },
          });
          let res = await fixture.requestDocument("/", {
            headers: { "X-React-Router-SPA-Mode": "yes" },
          });
          let html = await res.text();
          expect(html).toMatch('"isSpaMode":false');
          expect(html).toMatch('<h1 data-root="true">Root</h1>');
        });

        test("works when combined with a basename", async ({ page }) => {
          fixture = await createFixture({
            spaMode: true,
            files: {
              "react-router.config.ts": reactRouterConfig({
                basename: "/base/",
                ssr: false,
                splitRouteModules,
              }),
              "app/root.tsx": js`
                import { Outlet, Scripts } from "react-router";

                export default function Root() {
                  return (
                    <html lang="en">
                      <head></head>
                      <body>
                        <h1 data-root>Root</h1>
                        <Outlet />
                        <Scripts />
                      </body>
                    </html>
                  );
                }

                export function HydrateFallback() {
                  return (
                    <html lang="en">
                      <head></head>
                      <body>
                        <h1 data-loading>Loading SPA...</h1>
                        <Scripts />
                      </body>
                    </html>
                  );
                }
              `,
              "app/routes/_index.tsx": js`
                import * as React  from "react";
                import { useLoaderData } from "react-router";

                export async function clientLoader({ request }) {
                  return "Index Loader Data";
                }

                export default function Component() {
                  let data = useLoaderData();
                  const [mounted, setMounted] = React.useState(false);
                  React.useEffect(() => setMounted(true), []);

                  return (
                    <>
                      <h2 data-route>Index</h2>
                      <p data-loader-data>{data}</p>
                      {!mounted ? <h3>Unmounted</h3> : <h3 data-mounted>Mounted</h3>}
                    </>
                  );
                }
              `,
            },
          });
          appFixture = await createAppFixture(fixture);

          let app = new PlaywrightFixture(appFixture, page);
          await app.goto("/base/");
          await page.waitForSelector("[data-mounted]");
          expect(await page.locator("[data-route]").textContent()).toBe(
            "Index",
          );
          expect(await page.locator("[data-loader-data]").textContent()).toBe(
            "Index Loader Data",
          );
        });

        test("can be used to hydrate only a div", async ({ page }) => {
          fixture = await createFixture({
            spaMode: true,
            files: {
              "react-router.config.ts": reactRouterConfig({
                ssr: false,
                splitRouteModules,
              }),
              "app/index.html": String.raw`
                <!DOCTYPE html>
                <html lang="en">
                  <head>
                    <title>Not from Remix!</title>
                  </head>
                  <body>
                    <div id="app"><!-- Remix SPA --></div>
                  </body>
                </html>
              `,
              "app/entry.client.tsx": js`
                import { HydratedRouter } from "react-router/dom";
                import { startTransition, StrictMode } from "react";
                import { hydrateRoot } from "react-dom/client";

                startTransition(() => {
                  hydrateRoot(
                    document.querySelector("#app"),
                    <StrictMode>
                      <HydratedRouter />
                    </StrictMode>
                  );
                });
              `,
              "app/entry.server.tsx": js`
                import * as fs from "node:fs";
                import * as path from "node:path";
                import { PassThrough } from "node:stream";

                import type { EntryContext, RouterContextProvider } from "react-router";
                import { createReadableStreamFromReadable } from "@react-router/node";
                import { ServerRouter } from "react-router";
                import { renderToPipeableStream } from "react-dom/server";

                export default function handleRequest(
                  request: Request,
                  responseStatusCode: number,
                  responseHeaders: Headers,
                  remixContext: EntryContext,
                  loadContext: RouterContextProvider
                ) {
                  return handleBotRequest(
                    request,
                    responseStatusCode,
                    responseHeaders,
                    remixContext
                  );
                }

                async function handleBotRequest(
                  request: Request,
                  responseStatusCode: number,
                  responseHeaders: Headers,
                  remixContext: EntryContext
                ) {
                  const html = await new Promise((resolve, reject) => {
                    let shellRendered = false;
                    const { pipe, abort } = renderToPipeableStream(
                      <ServerRouter context={remixContext} url={request.url} />,
                      {
                        onAllReady() {
                          shellRendered = true;
                          const body = new PassThrough();
                          const stream = createReadableStreamFromReadable(body);

                          responseHeaders.set("Content-Type", "text/html");

                          resolve(
                            new Response(stream, {
                              headers: responseHeaders,
                              status: responseStatusCode,
                            }).text()
                          );

                          pipe(body);
                        },
                        onShellError(error: unknown) {
                          reject(error);
                        },
                        onError(error: unknown) {
                          responseStatusCode = 500;
                          // Log streaming rendering errors from inside the shell.  Don't log
                          // errors encountered during initial shell rendering since they'll
                          // reject and get logged in handleDocumentRequest.
                          if (shellRendered) {
                            console.error(error);
                          }
                        },
                      }
                    );

                    setTimeout(abort, 5000);
                  });

                  const shellHtml = fs
                    .readFileSync(
                      path.join(process.cwd(), "app/index.html")
                    )
                    .toString();

                  const finalHTML = shellHtml.replace("<!-- Remix SPA -->", html);
                  return new Response(finalHTML, {
                    headers: responseHeaders,
                    status: responseStatusCode,
                  });
                }
              `,
              "app/root.tsx": js`
                import { Outlet, Scripts } from "react-router";

                export default function Root() {
                  return (
                    <>
                      <h1 data-root>Root</h1>
                      <Outlet />
                      <Scripts />
                    </>
                  );
                }

                export function HydrateFallback() {
                  return (
                    <>
                      <h1 data-loading>Loading SPA...</h1>
                      <Scripts />
                    </>
                  );
                }
              `,
              "app/routes/_index.tsx": js`
                import * as React  from "react";
                import { useLoaderData } from "react-router";

                export async function clientLoader({ request }) {
                  return "Index Loader Data";
                }

                export default function Component() {
                  let data = useLoaderData();
                  const [mounted, setMounted] = React.useState(false);
                  React.useEffect(() => setMounted(true), []);

                  return (
                    <>
                      <h2 data-route>Index</h2>
                      <p data-loader-data>{data}</p>
                      {!mounted ? <h3>Unmounted</h3> : <h3 data-mounted>Mounted</h3>}
                    </>
                  );
                }
              `,
            },
          });
          appFixture = await createAppFixture(fixture);

          let app = new PlaywrightFixture(appFixture, page);
          await app.goto("/");
          expect(await page.locator("title").textContent()).toBe(
            "Not from Remix!",
          );
          await page.waitForSelector("[data-mounted]");
          expect(await page.locator("[data-route]").textContent()).toBe(
            "Index",
          );
          expect(await page.locator("[data-loader-data]").textContent()).toBe(
            "Index Loader Data",
          );
        });

        test("works for migration apps with only a root route and no loader", async ({
          page,
        }) => {
          fixture = await createFixture({
            spaMode: true,
            files: {
              "react-router.config.ts": reactRouterConfig({
                // We don't want to pick up the app/routes/_index.tsx file from
                // the template and instead want to use only the src/root.tsx
                // file below
                appDirectory: "src",
                ssr: false,
                splitRouteModules,
              }),
              "src/routes.ts": js`
                import { type RouteConfig } from "@react-router/dev/routes";
                import { flatRoutes } from "@react-router/fs-routes";

                export default flatRoutes() satisfies RouteConfig;
              `,
              "src/root.tsx": js`
                import {
                  Meta,
                  Links,
                  Outlet,
                  Routes,
                  Route,
                  Scripts,
                  ScrollRestoration,
                } from "react-router";

                export function Layout({ children }: { children: React.ReactNode }) {
                  return (
                    <html>
                      <head>
                        <Meta />
                        <Links />
                      </head>
                      <body>
                        {children}
                        <ScrollRestoration />
                        <Scripts />
                      </body>
                    </html>
                  );
                }

                export default function Root() {
                  return (
                    <>
                      <h1 data-root>Root</h1>
                      <Routes>
                        <Route path="/" element={<h2 data-index>Index</h2>} />
                      </Routes>
                    </>
                  );
                }

                export function HydrateFallback() {
                  return <h1 data-loading>Loading SPA...</h1>;
                }
              `,
            },
          });
          appFixture = await createAppFixture(fixture);

          let res = await fixture.requestDocument("/");
          let html = await res.text();
          expect(html).toMatch('<h1 data-loading="true">Loading SPA...</h1>');

          let logs: string[] = [];
          page.on("console", (msg) => logs.push(msg.text()));

          let app = new PlaywrightFixture(appFixture, page);
          await app.goto("/");
          await page.waitForSelector("[data-root]");
          expect(await page.locator("[data-root]").textContent()).toBe("Root");
          expect(await page.locator("[data-index]").textContent()).toBe(
            "Index",
          );
        });

        test("wraps default root HydrateFallback in user-provided Layout", async ({
          page,
        }) => {
          fixture = await createFixture({
            spaMode: true,
            files: {
              "react-router.config.ts": reactRouterConfig({
                // We don't want to pick up the app/routes/_index.tsx file from
                // the template and instead want to use only the src/root.tsx
                // file below
                appDirectory: "src",
                ssr: false,
                splitRouteModules,
              }),
              "src/routes.ts": js`
                import { type RouteConfig } from "@react-router/dev/routes";
                import { flatRoutes } from "@react-router/fs-routes";

                export default flatRoutes() satisfies RouteConfig;
              `,
              "src/root.tsx": js`
                import {
                  Meta,
                  Links,
                  Outlet,
                  Routes,
                  Route,
                  Scripts,
                  ScrollRestoration,
                } from "react-router";

                export function Layout({ children }: { children: React.ReactNode }) {
                  return (
                    <html>
                      <head>
                        <Meta />
                        <Links />
                      </head>
                      <body>
                        <div data-layout>
                          {children}
                        </div>
                        <ScrollRestoration />
                        <Scripts />
                      </body>
                    </html>
                  );
                }

                export default function Root() {
                  return (
                    <>
                      <h1 data-root>Root</h1>
                      <Routes>
                        <Route path="/" element={<h2 data-index>Index</h2>} />
                      </Routes>
                    </>
                  );
                }
              `,
            },
          });
          appFixture = await createAppFixture(fixture);

          let res = await fixture.requestDocument("/");
          let html = await res.text();
          expect(html.match(/<html/g)?.length).toBe(1);
          expect(html.match(/<\/html/g)?.length).toBe(1);
          expect(html.match(/window.__reactRouterContext =/g)?.length).toBe(1);
          expect(html).toMatch('<div data-layout="true">');
        });

        test("does not inherit single fetch revalidation behavior", async ({
          page,
        }) => {
          fixture = await createFixture({
            spaMode: true,
            files: {
              "react-router.config.ts": reactRouterConfig({
                ssr: false,
                splitRouteModules,
              }),
              "app/routes/_index.tsx": js`
                import { Link } from 'react-router';
                export default function Component() {
                  return <Link to="/parent">Go to parent</Link>;
                }
              `,
              "app/routes/parent.tsx": js`
                import { Link, Outlet } from 'react-router';
                let count = 0;
                export function clientLoader() {
                  return ++count;
                }
                export default function Component({ loaderData }) {
                  return (
                    <>
                      <h1>Parent: {loaderData}</h1>
                      <Link to="./child">Go to child</Link>
                      <Outlet />
                    </>
                  )
                }
              `,
              "app/routes/parent.child.tsx": js`
                import { Link } from 'react-router';
                export default function Component({ loaderData }) {
                  return <h2>Child</h2>;
                }
              `,
            },
          });
          appFixture = await createAppFixture(fixture);

          let app = new PlaywrightFixture(appFixture, page);
          await app.goto("/", true);
          await page.waitForSelector('a[href="/parent"]');
          await app.clickLink("/parent");
          await page.waitForSelector("h1");
          expect(await page.locator("h1").textContent()).toBe("Parent: 1");

          await app.clickLink("/parent/child");
          await page.waitForSelector("h2");
          expect(await page.locator("h1").textContent()).toBe("Parent: 1");
          expect(await page.locator("h2").textContent()).toBe("Child");
        });

        test("does not hydrate root loaderData if there's no root loader", async ({
          page,
        }) => {
          fixture = await createFixture({
            spaMode: true,
            files: {
              "react-router.config.ts": reactRouterConfig({
                ssr: false,
                splitRouteModules,
              }),
              "app/root.tsx": js`
                import {
                  Meta,
                  Links,
                  Outlet,
                  Routes,
                  Route,
                  Scripts,
                  ScrollRestoration,
                } from "react-router";

                export function Layout({ children }: { children: React.ReactNode }) {
                  return (
                    <html>
                      <head>
                        <Meta />
                        <Links />
                      </head>
                      <body>
                        {children}
                        <ScrollRestoration />
                        <Scripts />
                      </body>
                    </html>
                  );
                }

                let count = 0;
                export function clientLoader() {
                  return ++count;
                }

                export default function Root({ loaderData }) {
                  return (
                    <>
                      <h1>{loaderData}</h1>
                      <Outlet />
                    </>
                  );
                }
              `,
              "app/routes/_index.tsx": js`
                import { redirect } from 'react-router';
                export const clientLoader = () => redirect('/target');
                export default function() { return null; }
              `,
              "app/routes/target.tsx": js`
                import { useRouteLoaderData } from 'react-router';
                export default function Comp() {
                  return <h2>{useRouteLoaderData('root')}</h2>;
                }
              `,
            },
          });
          appFixture = await createAppFixture(fixture);

          let app = new PlaywrightFixture(appFixture, page);
          await app.goto("/");
          await page.waitForSelector("h2");
          expect(await page.locator("h1").textContent()).toBe("2");
          expect(await page.locator("h2").textContent()).toBe("2");
        });
      });

      test.describe("normal apps", () => {
        test.beforeAll(async () => {
          fixture = await createFixture({
            spaMode: true,
            files: {
              "react-router.config.ts": reactRouterConfig({
                ssr: false,
                splitRouteModules,
              }),
              "vite.config.ts": js`
                import { defineConfig } from "vite";
                import { reactRouter } from "@react-router/dev/vite";

                export default defineConfig({
                  build: { manifest: true },
                  plugins: [reactRouter()],
                });
              `,
              "public/styles-root.css": css`
                body {
                  background-color: rgba(255, 0, 0, 0.25);
                }
              `,
              "public/styles-index.css": css`
                body {
                  background-color: rgba(0, 255, 0, 0.25);
                }
              `,
              "app/root.tsx": js`
                import * as React from "react";
                import { Form, Link, Links, Meta, Outlet, Scripts, useLoaderData } from "react-router";

                export function meta() {
                  return [{
                    title: "Root Title"
                  }];
                }

                export function links() {
                  return [{
                    rel: "stylesheet",
                    href: "styles-root.css"
                  }];
                }

                export function loader() {
                  return { message: "Root Loader Data" };
                }

                export default function Root() {
                  let id = React.useId();
                  return (
                    <html lang="en">
                      <head>
                        <Meta />
                        <Links />
                      </head>
                      <body>
                          <h1 data-root>Root</h1>
                          <pre data-use-id>{id}</pre>
                          <nav>
                            <Link to="/about">/about</Link>
                            <br/>

                            <Form method="post" action="/about">
                              <button type="submit">
                                Submit /about
                              </button>
                            </Form>
                            <br/>

                            <Link to="/error">/error</Link>
                            <br/>

                            <Form method="post" action="/error">
                              <button type="submit">
                                Submit /error
                              </button>
                            </Form>
                            <br/>
                          </nav>
                          <Outlet />
                        <Scripts />
                      </body>
                    </html>
                  );
                }

                export function HydrateFallback() {
                  const id = React.useId();
                  const loaderData = useLoaderData();
                  const [hydrated, setHydrated] = React.useState(false);
                  React.useEffect(() => setHydrated(true), []);

                  return (
                    <html lang="en">
                      <head>
                        <Meta />
                        <Links />
                      </head>
                      <body>
                        <h1 data-loading>Loading SPA...</h1>
                        <p data-loader-data>{loaderData?.message}</p>
                        <pre data-use-id>{id}</pre>
                        {hydrated ? <h3 data-hydrated>Hydrated</h3> : null}
                        <Scripts />
                      </body>
                    </html>
                  );
                }
              `,
              "app/routes/_index.tsx": js`
                import * as React  from "react";
                import { useLoaderData } from "react-router";

                export function meta({ loaderData }) {
                  return [{
                    title: "Index Title: " + loaderData
                  }];
                }

                export function links() {
                  return [{
                    rel: "stylesheet",
                    href: "styles-index.css"
                  }];
                }

                export async function clientLoader({ request }) {
                  if (new URL(request.url).searchParams.has('slow')) {
                    await new Promise(r => setTimeout(r, 1000));
                  }
                  return "Index Loader Data";
                }

                export default function Component() {
                  let data = useLoaderData();
                  const [mounted, setMounted] = React.useState(false);
                  React.useEffect(() => setMounted(true), []);

                  return (
                    <>
                      <h2 data-route>Index</h2>
                      <p data-loader-data>{data}</p>
                      {!mounted ? <h3>Unmounted</h3> : <h3 data-mounted>Mounted</h3>}
                    </>
                  );
                }
              `,
              "app/routes/about.tsx": js`
                import { useActionData, useLoaderData } from "react-router";

                export function meta({ loaderData }) {
                  return [{
                    title: "About Title: " + loaderData
                  }];
                }

                export function clientLoader() {
                  return "About Loader Data";
                }

                export function clientAction() {
                  return "About Action Data";
                }

                export default function Component() {
                  let data = useLoaderData();
                  let actionData = useActionData();

                  return (
                    <>
                      <h2 data-route>About</h2>
                      <p data-loader-data>{data}</p>
                      <p data-action-data>{actionData}</p>
                    </>
                  );
                }
              `,
              "app/routes/error.tsx": js`
                import { useRouteError } from "react-router";

                export async function clientLoader({ serverLoader }) {
                  await serverLoader();
                  return null;
                }

                export async function clientAction({ serverAction }) {
                  await serverAction();
                  return null;
                }

                export default function Component() {
                  return <h2>Error</h2>;
                }

                export function ErrorBoundary() {
                  let error = useRouteError();
                  return <pre data-error>{error.data}</pre>
                }
              `,
            },
          });

          appFixture = await createAppFixture(fixture);
        });

        test.afterAll(() => {
          appFixture.close();
        });

        test("renders the root HydrateFallback initially with access to the root loader data", async () => {
          let res = await fixture.requestDocument("/");
          let html = await res.text();
          expect(html).toMatch('<h1 data-loading="true">Loading SPA...</h1>');
          expect(html).toMatch(
            '<p data-loader-data="true">Root Loader Data</p>',
          );
        });

        test("does not include Meta/Links from routes below the root", async ({
          page,
        }) => {
          let res = await fixture.requestDocument("/");
          let html = await res.text();
          expect(html).toMatch("<title>Root Title</title>");
          expect(html).toMatch(
            '<link rel="stylesheet" href="styles-root.css"/>',
          );
          expect(html).not.toMatch("Index Title");
          expect(html).not.toMatch("styles-index.css");

          let app = new PlaywrightFixture(appFixture, page);
          await app.goto("/");
          await page.waitForSelector("[data-mounted]");
          expect(
            await page.locator('link[href="styles-index.css"]'),
          ).toBeDefined();
          expect(await page.locator("[data-route]").textContent()).toBe(
            "Index",
          );
          expect(await page.locator("title").textContent()).toBe(
            "Index Title: Index Loader Data",
          );
        });

        test("hydrates", async ({ page }) => {
          let app = new PlaywrightFixture(appFixture, page);
          await app.goto("/");
          expect(await page.locator("[data-route]").textContent()).toBe(
            "Index",
          );
          expect(await page.locator("[data-loader-data]").textContent()).toBe(
            "Index Loader Data",
          );
          expect(await page.locator("[data-mounted]").textContent()).toBe(
            "Mounted",
          );
          expect(await page.locator("title").textContent()).toBe(
            "Index Title: Index Loader Data",
          );
        });

        test("hydrates a proper useId value", async ({ page }) => {
          // Ensure we SSR a proper useId value
          let res = await fixture.requestDocument("/");
          let html = await res.text();
          expect(html).toMatch(/<pre data-use-id="true">([^<>]+)<\/pre>/);
          let matches = /<pre data-use-id="true">([^<>]+)<\/pre>/.exec(html);
          expect(matches?.length).toBe(2);
          let useIdValue = matches?.[1];

          // We should hydrate the same useId value in HydrateFallback
          let app = new PlaywrightFixture(appFixture, page);
          await app.goto("/?slow");
          await page.waitForSelector("[data-hydrated]");
          expect(await page.locator("[data-use-id]").textContent()).toBe(
            useIdValue,
          );

          // Once hydrated, we should get a different useId value from the root Component
          await page.waitForSelector("[data-route]");
          expect(await page.locator("[data-route]").textContent()).toBe(
            "Index",
          );
          expect(await page.locator("[data-use-id]").textContent()).not.toBe(
            useIdValue,
          );
        });

        test("navigates and calls loaders", async ({ page }) => {
          let app = new PlaywrightFixture(appFixture, page);
          await app.goto("/");
          expect(await page.locator("[data-route]").textContent()).toBe(
            "Index",
          );

          await app.clickLink("/about");
          await page.waitForSelector('[data-route]:has-text("About")');
          expect(await page.locator("[data-route]").textContent()).toBe(
            "About",
          );
          expect(await page.locator("[data-loader-data]").textContent()).toBe(
            "About Loader Data",
          );
          expect(await page.locator("title").textContent()).toBe(
            "About Title: About Loader Data",
          );
        });

        test("navigates and calls actions/loaders", async ({ page }) => {
          let app = new PlaywrightFixture(appFixture, page);
          await app.goto("/");
          expect(await page.locator("[data-route]").textContent()).toBe(
            "Index",
          );

          await app.clickSubmitButton("/about");
          await page.waitForSelector('[data-route]:has-text("About")');
          expect(await page.locator("[data-route]").textContent()).toBe(
            "About",
          );
          expect(await page.locator("[data-action-data]").textContent()).toBe(
            "About Action Data",
          );
          expect(await page.locator("[data-loader-data]").textContent()).toBe(
            "About Loader Data",
          );
          expect(await page.locator("title").textContent()).toBe(
            "About Title: About Loader Data",
          );
        });

        test("errors if you call serverLoader", async ({ page }) => {
          let app = new PlaywrightFixture(appFixture, page);
          await app.goto("/");
          expect(await page.locator("[data-route]").textContent()).toBe(
            "Index",
          );

          await app.clickLink("/error");
          await page.waitForSelector("[data-error]");
          expect(await page.locator("[data-error]").textContent()).toBe(
            'Error: You are trying to call serverLoader() on a route that does not have a server loader (routeId: "routes/error")',
          );
        });

        test("errors if you call serverAction", async ({ page }) => {
          let app = new PlaywrightFixture(appFixture, page);
          await app.goto("/");
          expect(await page.locator("[data-route]").textContent()).toBe(
            "Index",
          );

          await app.clickSubmitButton("/error");
          await page.waitForSelector("[data-error]");
          expect(await page.locator("[data-error]").textContent()).toBe(
            'Error: You are trying to call serverAction() on a route that does not have a server action (routeId: "routes/error")',
          );
        });

        test("only generates client Vite manifest", () => {
          let viteManifestFiles = fs.readdirSync(
            path.join(fixture.projectDir, "build", "client", ".vite"),
          );

          expect(viteManifestFiles).toEqual(["manifest.json"]);
        });
      });
    });
  });

  test("uses the SPA fallback as index.html when a public/index.html exists", async ({
    page,
  }) => {
    // A `public/index.html` gets copied into the client build directory by
    // Vite, but the generated SPA shell must still be the main entry point
    // served at `/` by static hosts
    // https://github.com/remix-run/react-router/issues/15444
    fixture = await createFixture({
      spaMode: true,
      files: {
        "react-router.config.ts": reactRouterConfig({
          ssr: false,
        }),
        "public/index.html": String.raw`
          <link rel="icon" href="/favicon.png" type="image/png" />
          <link rel="manifest" href="/manifest.webmanifest" />
        `,
        "app/root.tsx": js`
          import { Links, Meta, Outlet, Scripts } from "react-router";

          export function links() {
            return [
              { rel: "icon", href: "/favicon.png", type: "image/png" },
              { rel: "manifest", href: "/manifest.webmanifest" },
            ];
          }

          export default function Root() {
            return (
              <html lang="en">
                <head>
                  <Meta />
                  <Links />
                </head>
                <body>
                  <h1 data-root>Root</h1>
                  <Outlet />
                  <Scripts />
                </body>
              </html>
            );
          }

          export function HydrateFallback() {
            return (
              <html lang="en">
                <head>
                  <Meta />
                  <Links />
                </head>
                <body>
                  <h1 data-loading>Loading SPA...</h1>
                  <Scripts />
                </body>
              </html>
            );
          }
        `,
        "app/routes/_index.tsx": js`
          export default function Component() {
            return <h2 data-route>Index</h2>;
          }
        `,
      },
    });

    let clientDir = path.join(fixture.projectDir, "build", "client");

    // The SPA fallback must not be left behind in \`__spa-fallback.html\`
    expect(fs.existsSync(path.join(clientDir, "__spa-fallback.html"))).toBe(
      false,
    );

    // \`index.html\` must be the full generated SPA shell, not the copied
    // \`public/index.html\`
    let html = await fs.promises.readFile(
      path.join(clientDir, "index.html"),
      "utf-8",
    );
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toMatch("<html");
    expect(html).toMatch("<body");
    expect(html).toMatch('<h1 data-loading="true">Loading SPA...</h1>');
    expect(html).toMatch('<link rel="icon" href="/favicon.png"');
    expect(html).toMatch("window.__reactRouterContext =");
    expect(html).toMatch("import(");

    // The document served at \`/\` must hydrate into the running app
    appFixture = await createAppFixture(fixture);
    try {
      let app = new PlaywrightFixture(appFixture, page);
      await app.goto("/");
      await page.waitForSelector("[data-root]");
      expect(await page.locator("[data-route]").textContent()).toBe("Index");
    } finally {
      appFixture.close();
    }
  });

  test("only imports the root route in the server build when SSRing index.html", async ({
    page,
  }) => {
    let fixture = await createFixture({
      spaMode: true,
      files: {
        "react-router.config.ts": reactRouterConfig({
          ssr: false,
        }),
        "vite.config.ts": js`
          import { defineConfig } from "vite";
          import { reactRouter } from "@react-router/dev/vite";

          export default defineConfig({
            build: { manifest: true },
            plugins: [reactRouter()],
          });
        `,
        "app/routeImportTracker.ts": js`
          // this is kinda silly, but this way we can track imports
          // that happen during SSR and during CSR
          export async function logImport(url: string) {
            try {
              const fs = await import("node:fs");
              const path = await import("node:path");
              fs.appendFileSync(path.join(process.cwd(), "ssr-route-imports.txt"), url + "\n");
            }
            catch (e) {
              (window.csrRouteImports ??= []).push(url);
            }
          }
        `,
        "app/root.tsx": js`
          import { Links, Meta, Outlet, Scripts } from "react-router";
          import { logImport } from "./routeImportTracker";
          logImport("app/root.tsx");

          export default function Root() {
            return (
              <html lang="en">
                <head>
                  <Meta />
                  <Links />
                </head>
                <body>
                  hello world
                  <Outlet />
                  <Scripts />
                </body>
              </html>
            );
          }
        `,
        "app/routes/_index.tsx": js`
          import { logImport } from "../routeImportTracker";
          logImport("app/routes/_index.tsx");

          // This should not cause an error on SSR because the module is not loaded
          console.log(window);

          export default function Component() {
            return "index";
          }
        `,
        "app/routes/about.tsx": js`
          import * as React  from "react";
          import { logImport } from "../routeImportTracker";
          logImport("app/routes/about.tsx");

          // This should not cause an error on SSR because the module is not loaded
          console.log(window);

          export default function Component() {
            const [mounted, setMounted] = React.useState(false);
            React.useEffect(() => setMounted(true), []);

            return (
              <>
                {!mounted ? <span>Unmounted</span> : <span data-mounted>Mounted</span>}
              </>
            );
          }
        `,
      },
    });

    let importedRoutes = (
      await fs.promises.readFile(
        path.join(fixture.projectDir, "ssr-route-imports.txt"),
        "utf-8",
      )
    )
      .trim()
      .split("\n");
    expect(importedRoutes).toStrictEqual([
      "app/root.tsx",
      // we should not have imported app/routes/_index.tsx
      // we should not have imported app/routes/about.tsx
    ]);

    appFixture = await createAppFixture(fixture);
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/about");
    await page.waitForSelector("[data-mounted]");
    // @ts-expect-error
    expect(await page.evaluate(() => window.csrRouteImports)).toStrictEqual([
      "app/root.tsx",
      "app/routes/about.tsx",
    ]);
  });

  test("hydrates NavLink active state for a deep link", async ({ page }) => {
    let fixture = await createFixture({
      spaMode: true,
      files: {
        "app/root.tsx": js`
          import { lazy, Suspense, useEffect, useState } from "react";
          import { Outlet, Scripts, useSearchParams } from "react-router";

          const Menu = lazy(() => import("./layout-menu"));

          export function Layout({ children }: { children: React.ReactNode }) {
            let [searchParams] = useSearchParams();
            let [initialTab] = useState(() => searchParams.get("tab") ?? "");
            useEffect(() => {
              document.body.dataset.initialTab = initialTab;
            }, [initialTab]);

            return (
              <html lang="en">
                <head>
                  <meta charSet="utf-8" />
                  <meta name="viewport" content="width=device-width, initial-scale=1" />
                </head>
                <body>
                  <Suspense>
                    <Menu />
                  </Suspense>
                  {children}
                  <Scripts />
                </body>
              </html>
            );
          }

          export default function App() {
            return <Outlet />;
          }
        `,
        "app/layout-menu.tsx": js`
          import { NavLink } from "react-router";

          export default function Menu() {
            return (
              <nav>
                <NavLink to="/" end>Home</NavLink>
                <NavLink to="/other">Other</NavLink>
              </nav>
            );
          }
        `,
        "app/routes/_index.tsx": js`
          export default function Index() {
            return <h1>Home page</h1>;
          }
        `,
        "app/routes/other.tsx": js`
          export default function Other() {
            return <h1>Other page</h1>;
          }
        `,
      },
    });
    let appFixture = await createAppFixture(fixture);
    let releaseMenu!: () => void;
    let menuReady = new Promise<void>((resolve) => {
      releaseMenu = resolve;
    });

    try {
      await page.route("**/assets/layout-menu-*.js", async (route) => {
        await menuReady;
        await route.continue();
      });
      let html = await (await fixture.requestDocument("/")).text();
      let anchors = html.match(/<a\b[^>]*>/g) ?? [];
      expect(anchors).toHaveLength(2);
      for (let anchor of anchors) {
        expect(anchor).not.toMatch(/\bactive\b|aria-current=/);
      }

      let app = new PlaywrightFixture(appFixture, page);
      await Promise.all([
        page.waitForRequest("**/assets/layout-menu-*.js"),
        app.goto("/other?tab=details", false),
      ]);
      await expect(page.locator("body")).toHaveAttribute(
        "data-initial-tab",
        "details",
      );
      await expect(page.locator("nav a")).toHaveCount(2);
      await expect(page.locator("nav a.active")).toHaveCount(0);
      await expect(page.locator("nav a[aria-current]")).toHaveCount(0);
      let otherLink = page.locator('a[href="/other"]');
      let prerenderedOtherLink = await otherLink.evaluateHandle((link) => link);
      releaseMenu();
      await expect(page.locator("h1")).toHaveText("Other page");
      await expect(page.locator('a[href="/"]')).not.toHaveClass(/\bactive\b/);
      await expect(otherLink).toHaveClass(/\bactive\b/);
      await expect(otherLink).toHaveAttribute("aria-current", "page");
      expect(
        await otherLink.evaluate(
          (link, original) => link === original,
          prerenderedOtherLink,
        ),
      ).toBe(true);
      await expect(page.locator("nav a[aria-current]")).toHaveCount(1);

      await app.clickLink("/");
      await expect(page.locator("h1")).toHaveText("Home page");
      await expect(page.locator("body")).toHaveAttribute(
        "data-initial-tab",
        "details",
      );
      await expect(page.locator('a[href="/"]')).toHaveClass(/\bactive\b/);
      await expect(otherLink).not.toHaveClass(/\bactive\b/);
    } finally {
      releaseMenu();
      appFixture.close();
    }
  });
});
