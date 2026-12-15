import http from "node:http";
import { expect } from "@playwright/test";

import {
  reactRouterConfig,
  test,
  viteConfig,
  type Files,
} from "./helpers/vite.js";

const templateName = "vite-8-template";

// Send the request path and headers as-is, without client-side URL
// normalization
function send(options: http.RequestOptions) {
  return new Promise<{ status?: number; text: string }>((resolve, reject) => {
    let req = http.request({ agent: false, ...options }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({ status: res.statusCode, text }));
    });
    req.on("error", reject);
    req.end();
  });
}

test.describe("Vite invalid requests", () => {
  // The dev and preview servers create the `Request` in separate middlewares
  for (let server of ["dev", "preview"] as const) {
    test(`${server} responds with a 400 for requests that cannot be converted to a Request`, async ({
      dev,
      vitePreview,
    }) => {
      let files: Files = async ({ port }) => ({
        "react-router.config.ts": reactRouterConfig(),
        "vite.config.ts": await viteConfig.basic({ port, templateName }),
        "app/routes/$.tsx": `
          export function loader({ request }) {
            return new Response("URL: " + new URL(request.url).pathname);
          }
        `,
      });

      let startServer = server === "dev" ? dev : vitePreview;
      let { port } = await startServer(files, templateName);

      let res = await send({ port, path: "/foo/bar" });
      expect(res.status).toBe(200);
      expect(res.text).toBe("URL: /foo/bar");

      for (let options of [
        { path: "/foo\\bar" },
        { path: "/foo/bar", headers: { Host: `localhost:${port}/baz` } },
      ]) {
        res = await send({ port, ...options });
        expect(res.status).toBe(400);
        expect(res.text).toBe("Bad Request");
      }
    });
  }
});
