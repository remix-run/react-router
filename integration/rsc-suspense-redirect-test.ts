import { test, expect } from "@playwright/test";

import { PlaywrightFixture } from "./helpers/playwright-fixture.js";
import {
  createAppFixture,
  createFixture,
  js,
} from "./helpers/create-fixture.js";
import type { AppFixture } from "./helpers/create-fixture.js";

test.describe("RSC Framework: redirect thrown inside <Suspense>", () => {
  let appFixture: AppFixture;

  test.beforeAll(async () => {
    let fixture = await createFixture({
      templateName: "rsc-vite-framework",
      files: {
        "app/blocker.tsx": js`
          "use client";
          import { useBlocker } from "react-router";

          export function Blocker() {
            useBlocker(({ nextLocation }) => {
              if (nextLocation.pathname !== "/blocked-target") return false;
              window.blockedRedirect = true;
              return true;
            });
            return null;
          }
        `,
        "app/root.tsx": js`
          import { Links, Meta, Outlet, Link } from "react-router";
          import { Blocker } from "./blocker";

          export function Layout({ children }) {
            return (
              <html lang="en">
                <head>
                  <Meta />
                  <Links />
                </head>
                <body>
                  <Link to="/">Home</Link>
                  <Blocker />
                  {children}
                </body>
              </html>
            );
          }

          export default function App() {
            return <Outlet />;
          }
        `,
        "app/routes/_index.tsx": js`
          import { Link } from "react-router";

          export function ServerComponent() {
            return (
              <>
                <h1 id="home">home</h1>
                <Link to="/redirect">Go</Link>
                <Link to="/redirect-blocked">Go blocked</Link>
              </>
            );
          }
        `,
        "app/routes/redirect.tsx": js`
          import { Suspense } from "react";
          import { redirect } from "react-router";

          async function Child() {
            await new Promise((resolve) => setTimeout(resolve, 200));
            throw redirect("/target");
          }

          export function ServerComponent() {
            return (
              <Suspense fallback={<p>Loading...</p>}>
                <Child />
              </Suspense>
            );
          }
        `,
        "app/routes/redirect-blocked.tsx": js`
          import { Suspense } from "react";
          import { redirect } from "react-router";

          async function Child() {
            await new Promise((resolve) => setTimeout(resolve, 200));
            throw redirect("/blocked-target");
          }

          export function ServerComponent() {
            return (
              <Suspense fallback={<p>Loading...</p>}>
                <Child />
              </Suspense>
            );
          }
        `,
        "app/routes/redirect-quoted.tsx": js`
          import { Suspense } from "react";
          import { redirect } from "react-router";

          async function Child() {
            await new Promise((resolve) => setTimeout(resolve, 200));
            throw redirect("'//127.0.0.1/target");
          }

          export function ServerComponent() {
            return (
              <Suspense fallback={<p>Loading...</p>}>
                <Child />
              </Suspense>
            );
          }
        `,
        "app/routes/target.tsx": js`
          export function ServerComponent() {
            return <h1 id="target">target</h1>;
          }
        `,
        "app/routes/blocked-target.tsx": js`
          export function ServerComponent() {
            return <h1 id="blocked-target">blocked target</h1>;
          }
        `,
      },
    });
    appFixture = await createAppFixture(fixture);
  });

  test.afterAll(() => {
    appFixture.close();
  });

  test("redirects on client navigation", async ({ page }) => {
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/", true);
    await page.evaluate(() => ((window as any).sameDocument = true));
    await page.getByText("Go", { exact: true }).click();
    await page.waitForURL(/\/target$/);
    await expect(page.locator("#target")).toHaveText("target");
    expect(await page.evaluate(() => (window as any).sameDocument)).toBe(true);
  });

  test("keeps the page when the redirect navigation is blocked", async ({
    page,
  }) => {
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/", true);
    await page.getByText("Go blocked").click();
    await page.waitForFunction(() => (window as any).blockedRedirect);
    await expect(page.getByText("Loading...")).toBeVisible();

    await page.getByText("Home").click();
    await expect(page.locator("#home")).toHaveText("home");
  });

  test("redirects on document request", async ({ page }) => {
    await page.goto(`${appFixture.serverUrl}/redirect`);
    await page.waitForURL(/\/target$/);
    await expect(page.locator("#target")).toHaveText("target");
  });

  test("keeps a quote-prefixed redirect from suspended render on the same origin", async ({
    page,
  }) => {
    await page.goto(`${appFixture.serverUrl}/redirect-quoted`);
    // The quote is part of a same-origin path, not stripped into another origin
    let { host } = new URL(appFixture.serverUrl);
    await page.waitForURL(
      (url) => url.host === host && url.pathname === "/'//127.0.0.1/target",
    );
  });
});
