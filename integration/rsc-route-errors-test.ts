import { test, expect } from "@playwright/test";

import {
  createAppFixture,
  createFixture,
  js,
} from "./helpers/create-fixture.js";
import type { Fixture, AppFixture } from "./helpers/create-fixture.js";
import { PlaywrightFixture } from "./helpers/playwright-fixture.js";

test.describe("RSC route errors", () => {
  let fixture: Fixture;
  let appFixture: AppFixture;

  test.beforeAll(async () => {
    fixture = await createFixture({
      templateName: "rsc-vite-framework",
      files: {
        "app/root.tsx": js`
          import { Outlet } from "react-router";

          export default function Root() {
            return (
              <html lang="en">
                <head />
                <body>
                  <Outlet />
                </body>
              </html>
            );
          }
        `,
        "app/routes/server-layout.tsx": js`
          import { Link, Outlet } from "react-router";

          // Opt out of revalidation so the route only gets its element back
          // when it has no loader data
          export function shouldRevalidate() {
            return false;
          }

          export const middleware = [
            async ({ request }, next) => {
              let { pathname } = new URL(request.url);
              if (pathname.includes("/before")) {
                throw new Error("Middleware error before next()");
              }
              let response = await next();
              if (pathname.includes("/after")) {
                throw new Error("Middleware error after next()");
              }
              return response;
            },
          ];

          export function ServerComponent() {
            return (
              <>
                <h1 data-server-layout>Server layout content</h1>
                <Outlet />
              </>
            );
          }

          export function ErrorBoundary() {
            return (
              <>
                <p data-error>Server layout error</p>
                <Link to="/server-layout/healthy">Healthy</Link>
              </>
            );
          }
        `,
        "app/routes/server-layout.before.tsx": js`
          export default function Before() {
            return <h2>Before</h2>;
          }
        `,
        "app/routes/server-layout.after.tsx": js`
          export default function After() {
            return <h2>After</h2>;
          }
        `,
        "app/routes/server-layout.healthy.tsx": js`
          export default function Healthy() {
            return <h2 data-healthy>Healthy</h2>;
          }
        `,
        "app/routes/server-parent.tsx": js`
          import { Link, Outlet } from "react-router";

          // Opt out of revalidation so the route only gets its element back
          // when it has no loader data
          export function shouldRevalidate() {
            return false;
          }

          export function ServerComponent() {
            return (
              <>
                <h1 data-server-parent>Server parent content</h1>
                <Outlet />
              </>
            );
          }

          export function ErrorBoundary() {
            return (
              <>
                <p data-error>Server parent error</p>
                <Link to="/server-parent/healthy">Healthy</Link>
              </>
            );
          }
        `,
        "app/routes/server-parent.broken.tsx": js`
          export function loader() {
            throw new Error("Child loader error");
          }

          export default function Broken() {
            return <h2>Broken</h2>;
          }
        `,
        "app/routes/server-parent.healthy.tsx": js`
          export default function Healthy() {
            return <h2 data-healthy>Healthy</h2>;
          }
        `,
        "app/routes/server-function/state.ts": js`
          export const state = { count: 0, failChildLoader: false };
        `,
        "app/routes/server-function/actions.ts": js`
          "use server";
          import { state } from "./state";

          export async function increment() {
            state.count++;
            state.failChildLoader = true;
          }
        `,
        "app/routes/server-function/route.tsx": js`
          import { Link, Outlet } from "react-router";
          import { state } from "./state";

          export function shouldRevalidate() {
            return false;
          }

          export function ServerComponent() {
            return (
              <>
                <h1 data-count>Count: {state.count}</h1>
                <Outlet />
              </>
            );
          }

          export function ErrorBoundary() {
            return (
              <>
                <p data-error>Server function error</p>
                <Link to="/server-function/healthy">Healthy</Link>
              </>
            );
          }
        `,
        "app/routes/server-function._index.tsx": js`
          import { state } from "./server-function/state";
          import { increment } from "./server-function/actions";

          export function loader() {
            if (state.failChildLoader) {
              state.failChildLoader = false;
              throw new Error("Child loader error");
            }
            return null;
          }

          export default function Index() {
            return (
              <form action={increment}>
                <button type="submit">Increment</button>
              </form>
            );
          }
        `,
        "app/routes/server-function.healthy.tsx": js`
          export default function Healthy() {
            return <h2 data-healthy>Healthy</h2>;
          }
        `,
      },
    });
    appFixture = await createAppFixture(fixture);
  });

  test.afterAll(() => {
    appFixture.close();
  });

  ["before", "after"].forEach((timing) => {
    test(`skips the server Component of a route whose middleware threw ${timing} next()`, async ({
      page,
    }) => {
      let res = await fixture.requestDocument(`/server-layout/${timing}`);
      expect(res.status).toBe(500);
      let html = await res.text();
      expect(html).toContain("Server layout error");
      expect(html).not.toContain("Server layout content");

      let app = new PlaywrightFixture(appFixture, page);
      await app.goto(`/server-layout/${timing}`, true);
      await page.waitForSelector("[data-error]");
      await app.clickLink("/server-layout/healthy");
      await page.waitForSelector("[data-healthy]");
      await expect(page.locator("[data-server-layout]")).toHaveText(
        "Server layout content",
      );
    });
  });

  test("restores a parent server Component that caught a child error on the next navigation", async ({
    page,
  }) => {
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/server-parent/broken", true);
    await page.waitForSelector("[data-error]");
    await app.clickLink("/server-parent/healthy");
    await page.waitForSelector("[data-healthy]");
    await expect(page.locator("[data-server-parent]")).toHaveText(
      "Server parent content",
    );
  });

  test("refetches a server Component skipped in a server function revalidation on the next navigation", async ({
    page,
  }) => {
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/server-function", true);
    await expect(page.locator("[data-count]")).toHaveText("Count: 0");
    await page.click("button[type=submit]");
    await page.waitForSelector("[data-error]");
    await app.clickLink("/server-function/healthy");
    await page.waitForSelector("[data-healthy]");
    await expect(page.locator("[data-count]")).toHaveText("Count: 1");
  });
});
