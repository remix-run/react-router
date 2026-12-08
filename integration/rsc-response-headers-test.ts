import { test, expect } from "@playwright/test";

import { PlaywrightFixture } from "./helpers/playwright-fixture.js";
import {
  createAppFixture,
  createFixture,
  js,
} from "./helpers/create-fixture.js";
import type { AppFixture, Fixture } from "./helpers/create-fixture.js";

// RSC Data Mode is covered in `rsc/rsc-test.ts`
test.describe("RSC Framework: unstable_responseHeaders and unstable_responseStatus", () => {
  let fixture: Fixture;
  let appFixture: AppFixture;

  test.beforeAll(async () => {
    fixture = await createFixture({
      templateName: "rsc-vite-framework",
      files: {
        "app/actions.ts": js`
          "use server";
          import { unstable_responseHeaders, unstable_responseStatus } from "react-router";

          export async function setCookie() {
            unstable_responseHeaders().append("Set-Cookie", "from-server-function=1; Path=/");
            unstable_responseStatus(400);
          }
        `,
        "app/routes/headers.tsx": js`
          import { unstable_responseHeaders, unstable_responseStatus } from "react-router";
          import { setCookie } from "../actions";

          export const middleware = [
            async (_, next) => {
              let response = await next();
              response.headers.set("X-Middleware", response.headers.get("X-Loader"));
            },
          ];

          export function loader({ request }) {
            unstable_responseHeaders().set("X-Loader", "loader");
            let status = new URL(request.url).searchParams.get("status");
            if (status) unstable_responseStatus(Number(status));
            return null;
          }

          export function ServerComponent() {
            return (
              <form action={setCookie}>
                <button type="submit" data-submit>Set cookie</button>
              </form>
            );
          }
        `,
      },
    });
    appFixture = await createAppFixture(fixture);
  });

  test.afterAll(() => {
    appFixture?.close();
  });

  test("sets headers and status from loaders and server functions", async ({
    page,
  }) => {
    let response = await fixture.requestDocument("/headers?status=404");
    expect(response.status).toBe(404);
    expect(response.headers.get("X-Loader")).toBe("loader");
    // Middleware sees the headers on the response from next()
    expect(response.headers.get("X-Middleware")).toBe("loader");

    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/headers");
    let actionResponse = page.waitForResponse(
      (response) => response.request().method() === "POST",
    );
    await page.click("[data-submit]");
    expect((await actionResponse).status()).toBe(400);
    await expect
      .poll(() => page.evaluate(() => document.cookie))
      .toContain("from-server-function=1");
  });
});
