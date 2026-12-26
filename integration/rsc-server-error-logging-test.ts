import { test, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  createAppFixture,
  createFixture,
  js,
} from "./helpers/create-fixture.js";
import type { AppFixture, Fixture } from "./helpers/create-fixture.js";

// These tests use the `rsc-vite-framework` template without custom
// `entry.rsc.tsx` / `entry.ssr.tsx` files, so they exercise the default RSC
// Framework Mode entries in `@react-router/dev/config/default-rsc-entries`.

test.describe("RSC Framework: server error logging", () => {
  let fixture: Fixture;
  let originalConsoleError: typeof console.error;
  let logged: unknown[][];

  test.beforeAll(async () => {
    fixture = await createFixture({
      templateName: "rsc-vite-framework",
      files: {
        "app/root.tsx": js`
          import { Links, Meta, Outlet, ScrollRestoration } from "react-router";

          export function Layout({ children }) {
            return (
              <html lang="en">
                <head>
                  <Meta />
                  <Links />
                </head>
                <body>
                  {children}
                  <ScrollRestoration />
                </body>
              </html>
            );
          }

          export default function App() {
            return <Outlet />;
          }
        `,
        "app/routes/loader-error.tsx": js`
          export function loader() {
            throw new Error("LOADER_ERROR_MESSAGE");
          }

          export default function LoaderError() {
            return <h1>LOADER_ERROR_ROUTE</h1>;
          }

          export function ErrorBoundary() {
            return <h1>CUSTOM_ERROR_BOUNDARY</h1>;
          }
        `,
        "app/routes/default-boundary.tsx": js`
          export function loader() {
            throw new Error("DEFAULT_BOUNDARY_ERROR_MESSAGE");
          }

          export default function DefaultBoundaryRoute() {
            return null;
          }
        `,
        "app/routes/render-error.tsx": js`
          export default function RenderErrorRoute() {
            throw new Error("SSR_RENDER_ERROR_MESSAGE");
          }
        `,
        "app/routes/server-component-error.tsx": js`
          export function ServerComponent() {
            throw new Error("SERVER_COMPONENT_ERROR_MESSAGE");
          }

          export function ErrorBoundary() {
            return <h1>CUSTOM_ERROR_BOUNDARY</h1>;
          }
        `,
        "app/routes/resource-error.tsx": js`
          export function loader() {
            throw new Error("RESOURCE_ERROR_MESSAGE");
          }
        `,
      },
    });
  });

  // The fixture's request helpers run the built server handler in this
  // process, so we can observe what it logs
  test.beforeEach(() => {
    logged = [];
    originalConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      logged.push(args);
    };
  });

  test.afterEach(() => {
    console.error = originalConsoleError;
  });

  function expectLoggedOnce(message: string) {
    let messages = logged
      .flat()
      .map((arg) => (arg instanceof Error ? arg.message : String(arg)));
    expect(messages.filter((entry) => entry.includes(message))).toHaveLength(1);
  }

  test("logs errors thrown from loaders", async () => {
    let response = await fixture.requestDocument("/loader-error");
    expect(response.status).toBe(500);
    expect(await response.text()).toContain("CUSTOM_ERROR_BOUNDARY");
    expectLoggedOnce("LOADER_ERROR_MESSAGE");
  });

  test("logs a loader error once when rendering the default root boundary", async () => {
    let response = await fixture.requestDocument("/default-boundary");
    expect(response.status).toBe(500);
    expect(await response.text()).toContain("Application Error");
    expectLoggedOnce("DEFAULT_BOUNDARY_ERROR_MESSAGE");
  });

  test("logs an SSR render error from the default root boundary", async () => {
    let response = await fixture.requestDocument("/render-error");
    expect(response.status).toBe(500);
    expect(await response.text()).toContain("Application Error");
    expectLoggedOnce("SSR_RENDER_ERROR_MESSAGE");
  });

  test("logs errors thrown while rendering server components", async () => {
    let response = await fixture.requestDocument("/server-component-error");
    expect(response.status).toBe(500);
    expect(await response.text()).toContain("CUSTOM_ERROR_BOUNDARY");
    expectLoggedOnce("SERVER_COMPONENT_ERROR_MESSAGE");
  });

  test("logs errors thrown from resource routes", async () => {
    let response = await fixture.requestResource("/resource-error");
    expect(response.status).toBe(500);
    await response.text();
    expectLoggedOnce("RESOURCE_ERROR_MESSAGE");
  });
});

// Server Functions need a browser, and the app server runs in a separate
// process, so this `entry.rsc.tsx` writes each `onError` call to a file
test.describe("RSC Framework: Server Function error logging", () => {
  let appFixture: AppFixture;
  let logFile = path.join(
    os.tmpdir(),
    `rsc-server-function-errors-${process.pid}-${Date.now()}.log`,
  );

  test.beforeAll(async () => {
    let fixture = await createFixture({
      templateName: "rsc-vite-framework",
      files: {
        "app/entry.rsc.tsx": js`
          import fs from "node:fs";
          import { unstable_reactRouterServeConfig } from "@react-router/dev/config/default-rsc-entries/entry.rsc";
          import {
            createTemporaryReferenceSet,
            decodeAction,
            decodeFormState,
            decodeReply,
            loadServerAction,
            renderToReadableStream,
          } from "@vitejs/plugin-rsc/rsc";
          import { unstable_matchRSCServerRequest as matchRSCServerRequest } from "react-router";
          import routes from "virtual:react-router/unstable_rsc/routes";

          export { unstable_reactRouterServeConfig };

          function fetchServer(request: Request) {
            return matchRSCServerRequest({
              createTemporaryReferenceSet,
              decodeAction,
              decodeFormState,
              decodeReply,
              loadServerAction,
              request,
              routes,
              onError(error) {
                fs.appendFileSync(
                  ${JSON.stringify(logFile)},
                  (error instanceof Error ? error.message : String(error)) + "\n",
                );
              },
              generateResponse(match, options) {
                return new Response(
                  renderToReadableStream(match.payload, options),
                  { status: match.statusCode, headers: match.headers },
                );
              },
            });
          }

          export default {
            async fetch(request: Request) {
              const ssr = await import.meta.viteRsc.loadModule<
                typeof import("./entry.ssr")
              >("ssr", "index");
              return ssr.generateHTML(request, await fetchServer(request));
            },
          };
        `,
        "app/routes/server-function/actions.ts": js`
          "use server";

          export async function fail() {
            throw new Error("SERVER_FUNCTION_ERROR_MESSAGE");
          }
        `,
        "app/routes/server-function/route.tsx": js`
          import { fail } from "./actions";

          export function ServerComponent() {
            return (
              <form action={fail}>
                <button type="submit">Fail</button>
              </form>
            );
          }

          export function ErrorBoundary() {
            return <h1>SERVER_FUNCTION_ERROR_BOUNDARY</h1>;
          }
        `,
      },
    });
    appFixture = await createAppFixture(fixture);
  });

  test.afterAll(() => {
    appFixture?.close();
    fs.rmSync(logFile, { force: true });
  });

  test("logs a Server Function error once", async ({ page }) => {
    await page.goto(appFixture.serverUrl + "/server-function", {
      waitUntil: "networkidle",
    });
    await page.getByRole("button", { name: "Fail" }).click();
    await expect(
      page.getByRole("heading", { name: "SERVER_FUNCTION_ERROR_BOUNDARY" }),
    ).toBeVisible();
    await page.waitForLoadState("networkidle");

    let logged = fs.readFileSync(logFile, "utf8").split("\n");
    expect(
      logged.filter((line) => line === "SERVER_FUNCTION_ERROR_MESSAGE"),
    ).toHaveLength(1);
  });
});
