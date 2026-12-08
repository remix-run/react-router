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
        "app/routes/_index.tsx": js`
          import { Link } from "react-router";

          export function ServerComponent() {
            return <Link to="/redirect">Go</Link>;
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
        "app/routes/target.tsx": js`
          export function ServerComponent() {
            return <h1 id="target">target</h1>;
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
    await app.goto("/");
    await page.getByText("Go").click();
    await page.waitForURL(/\/target$/);
    await expect(page.locator("#target")).toHaveText("target");
  });

  test("redirects on document request", async ({ page }) => {
    await page.goto(`${appFixture.serverUrl}/redirect`);
    await page.waitForURL(/\/target$/);
    await expect(page.locator("#target")).toHaveText("target");
  });
});
