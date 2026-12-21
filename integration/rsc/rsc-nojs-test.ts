import { test, expect } from "@playwright/test";
import getPort from "get-port";

import { implementations, js, setupRscTest, validateRSCHtml } from "./utils";

implementations.forEach((implementation) => {
  test.describe(`RSC nojs (${implementation.name})`, () => {
    let port: number;
    let stop: () => void;

    test.afterAll(() => {
      stop?.();
    });

    test.beforeAll(async () => {
      port = await getPort();
      stop = await setupRscTest({
        implementation,
        port,
        files: {
          "src/routes.ts": js`
            import type { unstable_RSCRouteConfig as RSCRouteConfig } from "react-router";

            export const routes = [
              {
                id: "root",
                path: "",
                lazy: () => import("./routes/root"),
                children: [
                  {
                    id: "home",
                    index: true,
                    lazy: () => import("./routes/home"),
                  },
                  {
                    id: "route-action",
                    path: "/route-action",
                    lazy: () => import("./routes/route-action"),
                  },
                  {
                    id: "render-redirect-lazy",
                    path: "/render-redirect/lazy/:id?",
                    lazy: () => import("./routes/render-redirect/lazy"),
                  },
                  {
                    id: "render-redirect",
                    path: "/render-redirect/:id?",
                    lazy: () => import("./routes/render-redirect/home"),
                  },
                ],
              },
            ] satisfies RSCRouteConfig;
          `,
          "src/routes/home.actions.ts": js`
            "use server";
            import { redirect } from "react-router";

            export async function redirectAction() {
              redirect("/?redirected=true", { headers: { "x-test": "test" } });
              return "redirected";
            }

            export async function incrementAction(prev) {
              return prev + 1;
            }
          `,
          "src/routes/home.client.tsx": js`
            "use client";
            import { useState } from "react";

            export function Counter() {
              const [count, setCount] = useState(0);
              return <button type="button" onClick={() => setCount(c => c + 1)} data-count>Count: {count}</button>;
            }
          `,
          "src/routes/home.tsx": js`
            "use client";
            import {useActionState} from "react";
            import { redirectAction, incrementAction } from "./home.actions";
            import { Counter } from "./home.client";

            export default function HomeRoute(props) {
              const [state, action] = useActionState(redirectAction, null);
              return (
                <div>
                  <form action={action}>
                    <button type="submit" data-submit>
                      Redirect via Server Function
                    </button>
                  </form>
                  {state && <div data-testid="state">{state}</div>}
                  <Counter />
                  <TestActionState />
                </div>
              );
            }

            function TestActionState() {
              const [state, action] = useActionState(incrementAction, 0);
              return (
                <form action={action}>
                  <button type="submit" data-action-state-increment-submit>
                    action-state-increment
                  </button>
                  <div data-action-state-increment-result>{state}</div>
                </form>
              );
            }
          `,

          "src/routes/route-action.tsx": js`
            export function loader() {
              return { message: "LOADER_DATA" };
            }

            export async function action({ request }) {
              let formData = await request.formData();
              return { message: "ACTION_DATA:" + formData.get("value") };
            }

            export default function RouteAction({ loaderData, actionData }) {
              return (
                <>
                  <p data-loader-data>{loaderData?.message ?? "NO_LOADER_DATA"}</p>
                  <p data-action-data>{actionData?.message ?? "NO_ACTION_DATA"}</p>
                </>
              );
            }
          `,
          "src/routes/render-redirect/home.tsx": js`
            import { Link, redirect } from "react-router";

            export default function RenderRedirect({ params: { id } }) {
              if (id === "redirect") {
                throw redirect("/render-redirect/redirected");
              }

              if (id === "external") {
                throw redirect("https://example.com/");
              }

              if (id === "unsupported-protocol") {
                throw redirect("about:blank");
              }

              return (
                <>
                  <h1>{id || "home"}</h1>
                  <Link to="/render-redirect/redirect">Redirect</Link>
                  <Link to="/render-redirect/external">External</Link>
                  <Link to="/render-redirect/unsupported-protocol">Unsupported</Link>
                </>
              )
            }
          `,
          "src/routes/render-redirect/lazy.tsx": js`
            import { Suspense } from "react";
            import { Link, redirect } from "react-router";

            export default function RenderRedirect({ params: { id } }) {
              return (
                <Suspense fallback={<p>Loading...</p>}>
                  <Lazy id={id} />
                </Suspense>
              );
            }

            async function Lazy({ id }) {
              await new Promise((r) => setTimeout(r, 0));

              if (id === "redirect") {
                throw redirect("/render-redirect/lazy/redirected");
              }

              if (id === "external") {
                throw redirect("https://example.com/");
              }

              if (id === "unsupported-protocol") {
                throw redirect("about:blank");
              }

              if (id === "quoted-external") {
                throw redirect("'//127.0.0.1:${port}/render-redirect/lazy/redirected");
              }

              return (
                <>
                  <h1>{id || "home"}</h1>
                  <Link to="/render-redirect/lazy/redirect">Redirect</Link>
                  <Link to="/render-redirect/external">External</Link>
                  <Link to="/render-redirect/lazy/unsupported-protocol">Unsupported</Link>
                </>
              );
            }
          `,
        },
      });
    });

    test("Supports React Server Functions side-effect redirect headers for document requests", async ({
      page,
    }, { project }) => {
      test.skip(project.name !== "chromium");

      await page.goto(`http://localhost:${port}/`);

      const responseHeadersPromise = new Promise<Record<string, string>>(
        (resolve) => {
          page.addListener("response", (response) => {
            if (response.request().method() === "POST") {
              resolve(response.headers());
            }
          });
        },
      );

      await page.click("[data-submit]");

      await page.waitForURL(`http://localhost:${port}/?redirected=true`);

      expect((await responseHeadersPromise)["x-test"]).toBe("test");

      // Ensure this is using RSC
      validateRSCHtml(await page.content());
    });

    test("Supports form state without JS", async ({ page }, { project }) => {
      test.skip(project.name !== "chromium");

      await page.goto(`http://localhost:${port}/`, {
        waitUntil: "networkidle",
      });
      await page.waitForSelector("[data-action-state-increment-result]");

      await expect(
        page.locator("[data-action-state-increment-result]"),
      ).toHaveText("0");
      await page.click("[data-action-state-increment-submit]");
      await expect(
        page.locator("[data-action-state-increment-result]"),
      ).toHaveText("1");

      // Ensure this is using RSC
      validateRSCHtml(await page.content());
    });

    test("Runs loaders after a document submission to a route action", async ({
      request,
    }) => {
      let response = await request.post(
        `http://localhost:${port}/route-action`,
        {
          form: { value: "submitted" },
          headers: { Origin: `http://localhost:${port}` },
        },
      );
      expect(response.status()).toBe(200);
      let html = await response.text();
      expect(html).toContain(
        '<p data-action-data="true">ACTION_DATA:submitted</p>',
      );
      expect(html).toContain('<p data-loader-data="true">LOADER_DATA</p>');
    });

    test("Suppport throwing redirect Response from render", async ({
      page,
    }) => {
      await page.goto(`http://localhost:${port}/render-redirect`);
      await expect(page.getByText("home")).toBeAttached();
      await page.getByText("Redirect").click();
      await page.waitForURL(
        `http://localhost:${port}/render-redirect/redirected`,
      );
      await expect(page.getByText("redirected")).toBeAttached();
    });

    test("Suppport throwing external redirect Response from render", async ({
      browserName,
      page,
    }) => {
      test.skip(
        browserName === "firefox",
        "Playwright doesn't like external redirects for tests. It times out waiting for the URL even though it navigates.",
      );
      await page.goto(`http://localhost:${port}/render-redirect`);
      await expect(page.getByText("home")).toBeAttached();
      await page.getByText("External").click();
      await expect(page).toHaveURL(`https://example.com/`);
    });

    test("Handles unsupported protocol redirect Responses from render", async ({
      page,
    }) => {
      let response = await page.request.get(
        `http://localhost:${port}/render-redirect/unsupported-protocol`,
        { maxRedirects: 0 },
      );
      expect(response.headers()["location"]).not.toBe("about:blank");
    });

    test("Suppport throwing redirect Response from suspended render", async ({
      page,
    }) => {
      await page.goto(`http://localhost:${port}/render-redirect/lazy/redirect`);
      await page.waitForURL(
        `http://localhost:${port}/render-redirect/lazy/redirected`,
      );
      await expect(page.getByText("redirected")).toBeAttached();
    });

    test("Suppport throwing external redirect Response from suspended render", async ({
      page,
      browserName,
    }) => {
      test.skip(
        browserName === "firefox",
        "Playwright doesn't like external redirects for tests. It times out waiting for the URL even though it navigates.",
      );
      await page.goto(`http://localhost:${port}/render-redirect/lazy/external`);
      await expect(page).toHaveURL(`https://example.com/`);
    });

    test("Handles unsupported protocol redirect Responses from suspended render", async ({
      page,
    }) => {
      let response = await page.request.get(
        `http://localhost:${port}/render-redirect/lazy/unsupported-protocol`,
      );
      expect(await response.text()).not.toContain(
        '<meta http-equiv="refresh" content="0;url=about:',
      );
    });

    test("Keeps a quote-prefixed redirect Response from suspended render on the same origin", async ({
      page,
    }) => {
      await page.goto(
        `http://localhost:${port}/render-redirect/lazy/quoted-external`,
      );
      // The quote is part of a same-origin path, not stripped into another origin
      await page.waitForURL(
        (url) =>
          url.host === `localhost:${port}` &&
          url.pathname ===
            `/render-redirect/lazy/'//127.0.0.1:${port}/render-redirect/lazy/redirected`,
      );
    });
  });
});
