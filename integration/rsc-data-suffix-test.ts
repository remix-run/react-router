import { test, expect } from "@playwright/test";
import getPort from "get-port";

import { createFixture, js } from "./helpers/create-fixture.js";
import { implementations, setupRscTest } from "./rsc/utils.js";

const protectedRoute = js`
  import { Outlet, redirect } from "react-router";

  export const middleware = [
    ({ request }) => {
      if (request.headers.get("Cookie") !== "session=valid") {
        throw redirect("/login");
      }
    },
  ];

  export default function Protected() {
    return <Outlet />;
  }
`;

const accountRoute = js`
  export function loader() {
    return "ACCOUNT_SECRET";
  }

  export function action() {
    return "ACCOUNT_ACTION";
  }

  export default function Account({ loaderData }) {
    return <p>{loaderData}</p>;
  }
`;

const reportRoute = js`
  export function loader() {
    return "REPORT_SECRET";
  }

  export default function Report({ loaderData }) {
    return <p>{loaderData}</p>;
  }
`;

for (let implementation of [undefined, ...implementations]) {
  test.describe(
    implementation
      ? `RSC Data .data suffixes (${implementation.name})`
      : "RSC Framework .data suffixes",
    () => {
      let request: (pathname: string, init?: RequestInit) => Promise<Response>;
      let stopAfterAll: (() => void) | undefined;

      test.beforeAll(async () => {
        if (implementation) {
          let port = await getPort();
          request = (pathname, init) =>
            fetch(`http://localhost:${port}${pathname}`, {
              redirect: "manual",
              ...init,
            });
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
                        id: "protected",
                        lazy: () => import("./routes/protected"),
                        children: [
                          {
                            id: "account",
                            path: "account",
                            lazy: () => import("./routes/account"),
                          },
                          {
                            id: "report",
                            path: "report.data",
                            lazy: () => import("./routes/report"),
                          },
                        ],
                      },
                    ],
                  },
                ] satisfies RSCRouteConfig;
              `,
              "src/routes/protected.tsx": protectedRoute,
              "src/routes/account.tsx": accountRoute,
              "src/routes/report.tsx": reportRoute,
            },
          });
        } else {
          let fixture = await createFixture({
            templateName: "rsc-vite-framework",
            files: {
              "app/routes.ts": js`
                import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

                export default [
                  index("routes/_index.tsx"),
                  layout("routes/protected.tsx", [
                    route("account", "routes/account.tsx"),
                    route("report.data", "routes/report.tsx"),
                  ]),
                ] satisfies RouteConfig;
              `,
              "app/routes/protected.tsx": protectedRoute,
              "app/routes/account.tsx": accountRoute,
              "app/routes/report.tsx": reportRoute,
            },
          });
          request = async (pathname, init) =>
            fixture.requestDocument(pathname, init);
        }
      });

      test.afterAll(() => stopAfterAll?.());

      test("runs parent middleware for the route without a suffix", async () => {
        let response = await request("/account");
        expect(response.status).toBe(302);
        expect(response.headers.get("Location")).toBe("/login");

        response = await request("/account.rsc");
        expect(response.status).toBe(202);
        expect(await response.text()).not.toContain("ACCOUNT_SECRET");
      });

      test("does not match the route without the .data suffix", async () => {
        for (let pathname of [
          "/account.data",
          "/account.data.rsc",
          "/account/_.data",
          "/account/_.data.rsc",
        ]) {
          let response = await request(pathname);
          expect(response.status, pathname).toBe(404);
          expect(await response.text(), pathname).not.toContain(
            "ACCOUNT_SECRET",
          );
        }

        for (let pathname of ["/account.data", "/account.data.rsc"]) {
          let response = await request(pathname, {
            method: "POST",
            body: new URLSearchParams({ intent: "mutate" }),
          });
          expect(response.status, pathname).toBe(404);
          expect(await response.text(), pathname).not.toContain(
            "ACCOUNT_ACTION",
          );
        }
      });

      test("matches a route whose path ends in .data", async () => {
        let response = await request("/report.data");
        expect(response.status).toBe(302);
        expect(response.headers.get("Location")).toBe("/login");

        response = await request("/report.data.rsc");
        expect(response.status).toBe(202);
        expect(await response.text()).not.toContain("REPORT_SECRET");

        response = await request("/report.data", {
          headers: { Cookie: "session=valid" },
        });
        expect(response.status).toBe(200);
        expect(await response.text()).toContain("REPORT_SECRET");
      });
    },
  );
}
