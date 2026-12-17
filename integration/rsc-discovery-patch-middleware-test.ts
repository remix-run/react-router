import { test, expect } from "@playwright/test";
import getPort from "get-port";

import {
  createAppFixture,
  createFixture,
  js,
} from "./helpers/create-fixture.js";
import { implementations, setupRscTest } from "./rsc/utils.js";

// The server error UI reads the request to pick the data it renders, and
// relies on the route middleware to authorize it
const protectedRoute = (errorBoundaryExport: string) => js`
  import { redirect, unstable_getRequest as getRequest } from "react-router";

  export const middleware = [
    ({ request }) => {
      if (request.headers.get("Cookie") !== "session=valid") {
        throw redirect("/login");
      }
    },
  ];

  export function loader() {
    return null;
  }

  export default function Protected() {
    return <h1>Protected</h1>;
  }

  export function ${errorBoundaryExport}() {
    let account = new URL(getRequest().url).searchParams.get("account");
    return <p>{"PROTECTED_SECRET:" + account}</p>;
  }
`;

const homeRoute = js`
  import { Link } from "react-router";

  export default function Home() {
    return <Link to="/boom">Boom</Link>;
  }
`;

const boomRoute = (errorBoundaryExport: string) => js`
  export function loader() {
    throw new Error("Boom");
  }

  export default function Boom() {
    return <h1>Not rendered</h1>;
  }

  export function ${errorBoundaryExport}() {
    return <p data-boom-boundary>Boom boundary</p>;
  }
`;

for (let implementation of [undefined, ...implementations]) {
  test.describe(
    implementation
      ? `RSC Data route discovery patches (${implementation.name})`
      : "RSC Framework route discovery patches",
    () => {
      let baseUrl: string;
      let stopAfterAll: (() => void) | undefined;

      test.beforeAll(async () => {
        if (implementation) {
          let port = await getPort();
          baseUrl = `http://localhost:${port}`;
          stopAfterAll = await setupRscTest({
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
                        id: "protected",
                        path: "protected",
                        lazy: () => import("./routes/protected"),
                      },
                      {
                        id: "boom",
                        path: "boom",
                        lazy: () => import("./routes/boom"),
                      },
                    ],
                  },
                ] satisfies RSCRouteConfig;
              `,
              "src/routes/home.tsx": homeRoute,
              "src/routes/protected.tsx": protectedRoute("ErrorBoundary"),
              "src/routes/boom.tsx": boomRoute("ErrorBoundary"),
            },
          });
        } else {
          let fixture = await createFixture({
            templateName: "rsc-vite-framework",
            files: {
              "app/routes/_index.tsx": homeRoute,
              "app/routes/protected.tsx": protectedRoute("ServerErrorBoundary"),
              "app/routes/boom.tsx": boomRoute("ServerErrorBoundary"),
            },
          });
          let app = await createAppFixture(fixture);
          baseUrl = app.serverUrl;
          stopAfterAll = () => app.close();
        }
      });

      test.afterAll(() => stopAfterAll?.());

      function request(pathname: string, init?: RequestInit) {
        return fetch(`${baseUrl}${pathname}`, { redirect: "manual", ...init });
      }

      test("does not render server error UI in patches for unmatched descendants", async () => {
        for (let pathname of [
          "/protected/extra.rsc?account=tenant-42",
          "/protected/extra?account=tenant-42",
        ]) {
          let response = await request(pathname);
          expect(response.status, pathname).toBe(404);
          expect(await response.text(), pathname).not.toContain(
            "PROTECTED_SECRET:tenant-42",
          );
        }
      });

      test("renders server error UI only after the route's middleware allows it", async () => {
        let response = await request("/protected.rsc?account=tenant-42");
        expect(response.status).toBe(202);
        expect(await response.text()).not.toContain(
          "PROTECTED_SECRET:tenant-42",
        );

        response = await request("/protected.rsc?account=tenant-42", {
          headers: { Cookie: "session=valid" },
        });
        expect(response.status).toBe(200);
        expect(await response.text()).toContain("PROTECTED_SECRET:tenant-42");
      });

      test("renders a discovered route's server error UI after a client navigation", async ({
        page,
      }) => {
        await page.goto(baseUrl, { waitUntil: "networkidle" });
        await page.evaluate(() => ((window as any).__noReload = true));
        await page.click("a[href='/boom']");
        await expect(page.locator("[data-boom-boundary]")).toHaveText(
          "Boom boundary",
        );
        expect(await page.evaluate(() => (window as any).__noReload)).toBe(
          true,
        );
      });
    },
  );
}
