import { test, expect } from "@playwright/test";
import getPort from "get-port";

import { implementations, js, setupRscTest } from "./utils";

implementations.forEach((implementation) => {
  test.describe(`RSC Server Function rerender (${implementation.name})`, () => {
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
                    id: "nav",
                    path: "nav",
                    lazy: () => import("./routes/nav"),
                    children: [
                      {
                        id: "nav-a",
                        index: true,
                        lazy: () => import("./routes/nav-a"),
                      },
                      {
                        id: "nav-b",
                        path: "b",
                        lazy: () => import("./routes/nav-b"),
                      },
                    ],
                  },
                  {
                    id: "resource",
                    path: "resource",
                    lazy: () => import("./routes/resource"),
                  },
                ],
              },
            ] satisfies RSCRouteConfig;
          `,
          "src/routes/count.ts": js`
            export let count = { value: 0 };
          `,
          "src/routes/home.actions.ts": js`
            "use server";
            import { count } from "./count";

            export async function increment() {
              await new Promise((resolve) => setTimeout(resolve, 500));
              count.value++;
            }
          `,
          "src/routes/home.client.tsx": js`
            "use client";
            import { useFetcher } from "react-router";
            import { increment } from "./home.actions";

            export function Controls() {
              let fetcher = useFetcher();
              return (
                <>
                  <form action={increment}>
                    <button type="submit" data-increment>Increment</button>
                  </form>
                  <button type="button" data-fetch onClick={() => fetcher.load("/resource")}>
                    Fetch
                  </button>
                  {fetcher.data ? <p data-fetcher-data>{fetcher.data.ok}</p> : null}
                </>
              );
            }
          `,
          "src/routes/home.tsx": js`
            import { count } from "./count";
            import { Controls } from "./home.client";

            export function loader() {
              return { count: count.value };
            }

            export default function Home({ loaderData }) {
              return (
                <>
                  <p data-count>Count: {loaderData.count}</p>
                  <Controls />
                </>
              );
            }
          `,
          "src/routes/nav.client.tsx": js`
            "use client";
            import { useRouteLoaderData } from "react-router";

            // A client component shows the router's loader data, which a stale
            // rerender would overwrite
            export function NavLoads() {
              return <p data-nav-loads>Loads: {useRouteLoaderData("nav").loads}</p>;
            }
          `,
          "src/routes/nav.tsx": js`
            import { Outlet } from "react-router";
            import { NavLoads } from "./nav.client";

            let loads = 0;
            export function loader() {
              return { loads: ++loads };
            }

            export default function Nav() {
              return (
                <>
                  <NavLoads />
                  <Outlet />
                </>
              );
            }
          `,
          "src/routes/nav-a.actions.ts": js`
            "use server";

            export async function slow() {
              await new Promise((resolve) => setTimeout(resolve, 1000));
            }
          `,
          "src/routes/nav-a.tsx": js`
            import { Link } from "react-router";
            import { slow } from "./nav-a.actions";

            export default function NavA() {
              return (
                <>
                  <form action={slow}>
                    <button type="submit" data-slow>Slow</button>
                  </form>
                  <Link to="/nav/b">Page B</Link>
                </>
              );
            }
          `,
          "src/routes/nav-b.tsx": js`
            export default function NavB() {
              return <h1>Page B</h1>;
            }
          `,
          "src/routes/resource.ts": js`
            export function loader() {
              return Response.json({ ok: "fetched" });
            }
          `,
        },
      });
    });

    test("applies the rerender when a fetcher updates router state during the call", async ({
      page,
    }) => {
      await page.goto(`http://localhost:${port}/`, {
        waitUntil: "networkidle",
      });
      await expect(page.locator("[data-count]")).toHaveText("Count: 0");

      await page.click("[data-increment]");
      await page.click("[data-fetch]");
      await expect(page.locator("[data-fetcher-data]")).toHaveText("fetched");

      await expect(page.locator("[data-count]")).toHaveText("Count: 1");
    });

    test("drops the rerender when a navigation commits during the call", async ({
      page,
    }) => {
      await page.goto(`http://localhost:${port}/nav`, {
        waitUntil: "networkidle",
      });
      let loads = page.locator("[data-nav-loads]");
      await expect(loads).toHaveText("Loads: 1");

      let serverFunctionResponse = page.waitForResponse(
        async (response) =>
          (await response.request().headerValue("rsc-action-id")) != null,
      );
      await page.click("[data-slow]");
      await page.getByRole("link", { name: "Page B" }).click();
      await (await serverFunctionResponse).finished();
      await page.waitForTimeout(250);

      // The navigation runs the parent loader right away (Loads: 2). The
      // Server Function's rerender runs it after the function's delay
      // (Loads: 3), but it was requested before the navigation committed, so
      // the navigation's data must win
      await expect(page.getByRole("heading")).toHaveText("Page B");
      await expect(loads).toHaveText("Loads: 2");
    });
  });
});
