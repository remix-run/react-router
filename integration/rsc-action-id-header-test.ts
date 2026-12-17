import { test, expect } from "@playwright/test";
import getPort from "get-port";

import { createFixture, js } from "./helpers/create-fixture.js";
import { implementations, setupRscTest } from "./rsc/utils.js";

const pricingRoute = js`
  export function headers() {
    return { "Cache-Control": "public, max-age=300" };
  }

  export default function Pricing() {
    return <h1>Pricing page</h1>;
  }
`;

for (let implementation of [undefined, ...implementations]) {
  test.describe(
    implementation
      ? `RSC Data rsc-action-id header (${implementation.name})`
      : "RSC Framework rsc-action-id header",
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
                        id: "pricing",
                        path: "pricing",
                        lazy: () => import("./routes/pricing"),
                      },
                    ],
                  },
                ] satisfies RSCRouteConfig;
              `,
              "src/routes/pricing.tsx": pricingRoute,
            },
          });
        } else {
          let fixture = await createFixture({
            templateName: "rsc-vite-framework",
            files: {
              "app/routes/pricing.tsx": pricingRoute,
            },
          });
          request = async (pathname, init) =>
            fixture.requestDocument(pathname, init);
        }
      });

      test.afterAll(() => stopAfterAll?.());

      ["GET", "HEAD"].forEach((method) => {
        test(`ignores the header on ${method} document requests`, async () => {
          let response = await request("/pricing", {
            method,
            headers: { "rsc-action-id": "x" },
          });
          expect(response.status).toBe(200);
          expect(response.headers.get("Content-Type")).toBe(
            "text/html; charset=utf-8",
          );
          expect(response.headers.get("Cache-Control")).toBe(
            "public, max-age=300",
          );
          if (method === "GET") {
            expect(await response.text()).toContain("<h1>Pricing page</h1>");
          }
        });
      });
    },
  );
}
