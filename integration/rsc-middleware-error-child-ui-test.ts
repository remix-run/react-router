import { test, expect } from "@playwright/test";
import getPort from "get-port";

import { createFixture, js } from "./helpers/create-fixture.js";
import { implementations, setupRscTest } from "./rsc/utils.js";

const parentRoute = (errorBoundaryExport: string) => js`
  import { Outlet, data } from "react-router";

  export const middleware = [
    ({ request }) => {
      if (request.headers.get("Cookie") !== "session=valid") {
        throw data("Forbidden", { status: 403 });
      }
    },
  ];

  export default function Parent() {
    return <Outlet />;
  }

  export function ${errorBoundaryExport}() {
    return <p>PARENT_FORBIDDEN</p>;
  }
`;

// The child's server UI reads the request to pick the data it renders, and
// relies on the parent's middleware to authorize it
const childRoute = (layoutExport: string, errorBoundaryExport: string) => js`
  import { unstable_getRequest as getRequest } from "react-router";

  function getSecret() {
    let account = new URL(getRequest().url).searchParams.get("account");
    return "CHILD_SECRET:" + account;
  }

  export function loader() {
    return null;
  }

  export default function Child() {
    return <h1>Child</h1>;
  }

  export function ${layoutExport}({ children }) {
    return <div data-secret={getSecret()}>{children}</div>;
  }

  export function ${errorBoundaryExport}() {
    return <p>{getSecret()}</p>;
  }
`;

for (let implementation of [undefined, ...implementations]) {
  test.describe(
    implementation
      ? `RSC Data middleware errors above a route (${implementation.name})`
      : "RSC Framework middleware errors above a route",
    () => {
      let request: (pathname: string, init?: RequestInit) => Promise<Response>;
      let stopAfterAll: (() => void) | undefined;

      test.beforeAll(async () => {
        if (implementation) {
          let port = await getPort();
          request = (pathname, init) =>
            fetch(`http://localhost:${port}${pathname}`, init);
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
                        id: "parent",
                        path: "parent",
                        lazy: () => import("./routes/parent"),
                        children: [
                          {
                            id: "child",
                            path: "child",
                            lazy: () => import("./routes/child"),
                          },
                        ],
                      },
                    ],
                  },
                ] satisfies RSCRouteConfig;
              `,
              "src/routes/parent.tsx": parentRoute("ErrorBoundary"),
              "src/routes/child.tsx": childRoute("Layout", "ErrorBoundary"),
            },
          });
        } else {
          let fixture = await createFixture({
            templateName: "rsc-vite-framework",
            files: {
              "app/routes/parent.tsx": parentRoute("ServerErrorBoundary"),
              "app/routes/parent.child.tsx": childRoute(
                "ServerLayout",
                "ServerErrorBoundary",
              ),
            },
          });
          request = async (pathname, init) =>
            fixture.requestDocument(pathname, init);
        }
      });

      test.afterAll(() => stopAfterAll?.());

      test("does not render a route's server UI when an ancestor's middleware throws", async () => {
        for (let pathname of [
          "/parent/child?account=tenant-42",
          "/parent/child.rsc?account=tenant-42",
        ]) {
          let response = await request(pathname);
          expect(response.status, pathname).toBe(403);
          let body = await response.text();
          expect(body, pathname).toContain("PARENT_FORBIDDEN");
          expect(body, pathname).not.toContain("CHILD_SECRET:tenant-42");
        }
      });

      test("renders a route's server UI once its ancestors' middleware allows it", async () => {
        let response = await request("/parent/child?account=tenant-42", {
          headers: { Cookie: "session=valid" },
        });
        expect(response.status).toBe(200);
        expect(await response.text()).toContain("CHILD_SECRET:tenant-42");
      });
    },
  );
}
