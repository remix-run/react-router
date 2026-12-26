import { test, expect } from "@playwright/test";
import getPort from "get-port";

import {
  createAppFixture,
  createFixture,
  js,
} from "./helpers/create-fixture.js";
import { implementations, setupRscTest } from "./rsc/utils.js";

const boomRoute = (errorBoundaryExport: string) => js`
  export function loader() {
    throw new Error("Sensitive server details");
  }

  export default function Boom() {
    return <h1>Not rendered</h1>;
  }

  export function ${errorBoundaryExport}({ error }) {
    return (
      <>
        <p data-message>{error instanceof Error ? error.message : "unknown"}</p>
        <pre data-stack>{error instanceof Error ? error.stack : ""}</pre>
      </>
    );
  }
`;

for (let implementation of [undefined, ...implementations]) {
  test.describe(
    implementation
      ? `RSC Data server ErrorBoundary production errors (${implementation.name})`
      : "RSC Framework ServerErrorBoundary production errors",
    () => {
      let request: (pathname: string) => Promise<Response>;
      let stopAfterAll: (() => void) | undefined;

      test.beforeAll(async () => {
        if (implementation) {
          let port = await getPort();
          request = (pathname) => fetch(`http://localhost:${port}${pathname}`);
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
                        id: "boom",
                        path: "boom",
                        lazy: () => import("./routes/boom"),
                      },
                    ],
                  },
                ] satisfies RSCRouteConfig;
              `,
              "src/routes/boom.tsx": boomRoute("ErrorBoundary"),
            },
          });
        } else {
          let fixture = await createFixture({
            templateName: "rsc-vite-framework",
            files: {
              "app/routes/boom.tsx": boomRoute("ServerErrorBoundary"),
            },
          });
          // Run the production server, which sets NODE_ENV=production
          let app = await createAppFixture(fixture);
          request = (pathname) => fetch(`${app.serverUrl}${pathname}`);
          stopAfterAll = () => app.close();
        }
      });

      test.afterAll(() => stopAfterAll?.());

      test("sanitizes loader errors rendered by a server boundary", async () => {
        for (let pathname of ["/boom", "/boom.rsc"]) {
          let response = await request(pathname);
          expect(response.status, pathname).toBe(500);
          let body = await response.text();
          expect(body, pathname).toContain("Unexpected Server Error");
          expect(body, pathname).not.toContain("Sensitive server details");
          expect(body, pathname).not.toMatch(/boom[^"]*\.js:\d+/);
        }
      });
    },
  );
}
