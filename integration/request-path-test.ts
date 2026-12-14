import http from "node:http";
import { expect } from "@playwright/test";

import type { AppFixture } from "./helpers/create-fixture.js";
import {
  createAppFixture,
  createFixture,
  js,
} from "./helpers/create-fixture.js";
import {
  type Files,
  type TemplateName,
  reactRouterConfig,
  test,
  viteConfig,
} from "./helpers/vite.js";

const routeFiles = {
  "app/routes/_index.tsx": js`
    export default function Index() {
      return <div>pizza</div>;
    }
  `,
  "app/routes/burgers.tsx": js`
    export default function Burgers() {
      return <div>cheeseburger</div>;
    }
  `,
};

// Use `http.request` so the path is sent to the server exactly as written
function get(
  port: number,
  path: string,
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    let req = http.request({ host: "localhost", port, path }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({ status: res.statusCode!, text }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function expectRequestPathHandling(port: number) {
  let res = await get(port, "/burgers");
  expect(res.status).toBe(200);
  expect(res.text).toMatch("cheeseburger");

  // Literal backslashes in the path are rejected
  res = await get(port, "/x\\..\\burgers");
  expect(res.status).toBe(400);
  expect(res.text).toBe("Bad Request");

  // Percent-encoded backslashes in the path reach the app
  res = await get(port, "/x%5C..%5Cburgers");
  expect(res.status).toBe(404);

  // Backslashes in the query string reach the app
  res = await get(port, "/burgers?a=b\\c");
  expect(res.status).toBe(200);
  expect(res.text).toMatch("cheeseburger");
}

test.describe("request paths", () => {
  for (const templateName of [
    "vite-5-template",
    "rsc-vite-framework",
  ] as const satisfies TemplateName[]) {
    test.describe(`react-router-serve (${templateName})`, () => {
      let appFixture: AppFixture;

      test.beforeAll(async () => {
        let fixture = await createFixture({
          templateName,
          useReactRouterServe: true,
          files: routeFiles,
        });
        appFixture = await createAppFixture(fixture);
      });

      test.afterAll(() => {
        appFixture.close();
      });

      test("rejects literal backslashes in the path", async () => {
        await expectRequestPathHandling(
          Number(new URL(appFixture.serverUrl).port),
        );
      });
    });
  }

  test("vite dev rejects literal backslashes in the path", async ({ dev }) => {
    let files: Files = async ({ port }) => ({
      "vite.config.ts": await viteConfig.basic({ port }),
      ...routeFiles,
    });
    let { port } = await dev(files);
    await expectRequestPathHandling(port);
  });

  test("vite preview rejects literal backslashes in the path", async ({
    vitePreview,
  }) => {
    let files: Files = async ({ port }) => ({
      "react-router.config.ts": reactRouterConfig({
        future: { v8_viteEnvironmentApi: true },
      }),
      "vite.config.ts": await viteConfig.basic({
        port,
        templateName: "vite-8-template",
      }),
      ...routeFiles,
    });
    let { port } = await vitePreview(files, "vite-8-template");
    await expectRequestPathHandling(port);
  });

  test("RSC vite dev rejects literal backslashes in the path", async ({
    dev,
  }) => {
    let files: Files = async ({ port }) => ({
      "vite.config.ts": await viteConfig.basic({
        port,
        templateName: "rsc-vite-framework",
      }),
      ...routeFiles,
    });
    let { port } = await dev(files, "rsc-vite-framework");
    await expectRequestPathHandling(port);
  });

  test("RSC vite preview rejects literal backslashes in the path", async ({
    vitePreview,
  }) => {
    let files: Files = async ({ port }) => ({
      "vite.config.ts": await viteConfig.basic({
        port,
        templateName: "rsc-vite-framework",
      }),
      ...routeFiles,
    });
    let { port } = await vitePreview(files, "rsc-vite-framework");
    await expectRequestPathHandling(port);
  });

  test("cloudflare dev proxy rejects literal backslashes in the path", async ({
    dev,
  }) => {
    let files: Files = async ({ port }) => ({
      "vite.config.ts": `
        import { reactRouter } from "@react-router/dev/vite";
        import { cloudflareDevProxy } from "@react-router/dev/vite/cloudflare";

        export default {
          ${await viteConfig.server({ port })}
          plugins: [cloudflareDevProxy(), reactRouter()],
        }
      `,
      "wrangler.toml": `
        compatibility_date = "2025-03-17"
      `,
      ...routeFiles,
    });
    let { port } = await dev(files, "cloudflare-dev-proxy-template");
    await expectRequestPathHandling(port);
  });
});
