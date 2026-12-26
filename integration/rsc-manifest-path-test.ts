import { expect } from "@playwright/test";

import {
  reactRouterConfig,
  test,
  type Files,
  type TemplateName,
  viteConfig,
} from "./helpers/vite.js";

const js = String.raw;
const templateName = "rsc-vite-framework" as const satisfies TemplateName;

// `/__manifest` is the Framework Mode default, so also check that RSC Framework
// Mode uses it when it's set explicitly
for (let [server, manifestPath] of [
  ["vitePreview", "/custom-manifest"],
  ["dev", "/__manifest"],
] as const) {
  test(`RSC Framework Mode discovers routes from routeDiscovery.manifestPath (${server}, ${manifestPath})`, async ({
    page,
    dev,
    vitePreview,
  }) => {
    let files: Files = async ({ port }) => ({
      "vite.config.ts": await viteConfig.basic({ port, templateName }),
      "react-router.config.ts": reactRouterConfig({
        basename: "/base",
        routeDiscovery: { mode: "lazy", manifestPath },
      }),
      "app/routes/_index.tsx": js`
        import { Link } from "react-router";

        export default function Index() {
          return (
            <>
              <h1>Home</h1>
              <Link to="/other">Other</Link>
              <Link to="/files/report.manifest" discover="none">Report</Link>
            </>
          );
        }
      `,
      "app/routes/other.tsx": js`
        import { Link } from "react-router";

        export default function Other() {
          return <><h1>Other</h1><Link to="/">Home</Link></>;
        }
      `,
      "app/routes/files.$name.tsx": js`
        export default function File({ params }) {
          return <h1>File: {params.name}</h1>;
        }
      `,
    });
    let start = server === "dev" ? dev : vitePreview;
    let { port } = await start(files, templateName);
    let origin = `http://localhost:${port}`;

    let manifestRequests: string[] = [];
    let versions: (string | null)[] = [];
    let suffixRequests: string[] = [];
    let documentRequests: string[] = [];
    page.on("request", (request) => {
      let url = new URL(request.url());
      if (request.resourceType() === "document") {
        documentRequests.push(url.pathname);
      } else if (url.pathname === `/base${manifestPath}`) {
        versions.push(url.searchParams.get("version"));
        manifestRequests.push(url.searchParams.get("paths")!);
      } else if (url.pathname.endsWith(".manifest")) {
        suffixRequests.push(url.pathname);
      }
    });

    // Eager discovery of rendered links. StrictMode can repeat a request in dev.
    await page.goto(`${origin}/base/`);
    await expect
      .poll(() => [...new Set(manifestRequests)])
      .toEqual(["/base,/base/other"]);
    await page.getByRole("link", { name: "Other" }).click();
    await expect(page.getByRole("heading", { name: "Other" })).toBeVisible();
    await page.getByRole("link", { name: "Home" }).click();

    // Discovery during a navigation, to a route with a `.manifest` URL
    await page.getByRole("link", { name: "Report" }).click();
    await expect(
      page.getByRole("heading", { name: "File: report.manifest" }),
    ).toBeVisible();
    expect(manifestRequests).toContain(
      "/base,/base/files,/base/files/report.manifest",
    );
    expect(versions).not.toContain(null);
    expect(suffixRequests).toEqual([]);
    expect(documentRequests).toEqual(["/base/"]);

    // Document request for a `.manifest` URL
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "File: report.manifest" }),
    ).toBeVisible();
  });
}

test("RSC Framework Mode discovers the root route from /_.manifest by default", async ({
  page,
  dev,
}) => {
  let files: Files = async ({ port }) => ({
    "vite.config.ts": await viteConfig.basic({ port, templateName }),
    "app/routes/_index.tsx": js`
      export default function Index() {
        return <h1>Home</h1>;
      }
    `,
    "app/routes/other.tsx": js`
      import { Link } from "react-router";

      export default function Other() {
        return <Link to="/">Home</Link>;
      }
    `,
  });
  let { port } = await dev(files, templateName);

  let manifestResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith(".manifest"),
  );
  await page.goto(`http://localhost:${port}/other`);
  let response = await manifestResponse;
  expect(new URL(response.url()).pathname).toBe("/_.manifest");
  expect(response.status()).toBe(200);

  await page.getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
});
