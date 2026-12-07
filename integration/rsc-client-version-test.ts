import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page } from "@playwright/test";

import {
  build,
  createProject,
  reactRouterConfig,
  test,
  type Files,
  type TemplateName,
  viteConfig,
} from "./helpers/vite.js";

const js = String.raw;
const templateName = "rsc-vite-framework" as const satisfies TemplateName;

function getFiles() {
  return {
    "app/root.tsx": js`
      import { Link, Outlet, useNavigation, useRouteError } from "react-router";

      export function Layout({ children }) {
        let navigation = useNavigation();
        return (
          <html lang="en">
            <body>
              <p data-navigation-state>{navigation.state}</p>
              {children}
            </body>
          </html>
        );
      }

      export default function Root() {
        return (
          <>
            <Link to="/other?token=abc123&ref=campaign#section1">
              Go to Other
            </Link>
            <Outlet />
          </>
        );
      }

      export function ErrorBoundary() {
        let error = useRouteError();
        return (
          <>
            <p data-error>{error.message}</p>
            <p data-error-cause>{error.cause?.message}</p>
          </>
        );
      }
    `,
    "app/routes/_index.tsx": js`
      export default function Index() {
        return <h1>Home</h1>;
      }
    `,
    "app/routes/other.tsx": js`
      import { useLocation } from "react-router";

      export default function Other() {
        let location = useLocation();
        return (
          <h1 data-location>
            {location.pathname + location.search + location.hash}
          </h1>
        );
      }
    `,
  };
}

function getServerFunctionFiles() {
  return {
    ...getFiles(),
    "app/actions.ts": js`
      "use server";

      export async function increment(count: number) {
        return count + 1;
      }
    `,
    "app/routes/_index.tsx": js`
      import { Counter } from "../counter";

      export default function Index() {
        return <Counter />;
      }
    `,
    "app/counter.tsx": js`
      "use client";

      import { useActionState, useEffect, useState } from "react";
      import { increment } from "./actions";

      export function Counter() {
        let [count, action] = useActionState(increment, 0);
        let [hydrated, setHydrated] = useState(false);
        useEffect(() => setHydrated(true), []);

        return (
          <form id="counter" action={action}>
            <output>{count}</output>
            <button disabled={!hydrated} type="submit">Increment</button>
          </form>
        );
      }
    `,
  };
}

function trackDocumentRequests(page: Page) {
  let requests: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "document") {
      requests.push(request.url());
    }
  });
  return requests;
}

async function interceptWithStaleClientVersion(page: Page) {
  let manifestRequests: string[] = [];
  await page.route(/\.manifest(?:\?|$)/, async (route) => {
    let url = new URL(route.request().url());
    manifestRequests.push(url.href);
    url.searchParams.set("version", "stale");
    await route.continue({ url: url.href });
  });
  return manifestRequests;
}

test.describe("RSC client versions", () => {
  test("renders a server component on the initial request with a client loader", async ({
    page,
    dev,
  }) => {
    let files: Files = async ({ port }) => ({
      "vite.config.ts": await viteConfig.basic({ port, templateName }),
      ...getFiles(),
      "app/routes.ts": js`
        import { type RouteConfig, index } from "@react-router/dev/routes";

        export default [index("routes/home.tsx")] satisfies RouteConfig;
      `,
      "app/routes/home.tsx": js`
        export function clientLoader() {
          return null;
        }

        export function ServerComponent() {
          return <h1>Hello</h1>;
        }
      `,
    });
    let { port } = await dev(files, templateName);

    await page.goto(`http://localhost:${port}/`);
    await expect(page.getByRole("heading", { name: "Hello" })).toBeVisible();
  });

  test("derives the client version from the Vite RSC assets manifest", async ({
    page,
    request,
    vitePreview,
  }) => {
    let files: Files = async () => getFiles();
    let { cwd, port } = await vitePreview(files, templateName);
    let baseUrl = `http://localhost:${port}`;
    let documentRequests = trackDocumentRequests(page);
    let manifestRequests: string[] = [];
    page.on("request", (request) => {
      if (/\.manifest(?:\?|$)/.test(request.url())) {
        manifestRequests.push(request.url());
      }
    });

    await page.goto(`${baseUrl}/`);
    await expect.poll(() => manifestRequests.length).toBeGreaterThan(0);
    expect(manifestRequests[0]).toMatch(
      /\/other\.manifest\?version=[a-f0-9]{8}$/,
    );

    let clientVersion = new URL(manifestRequests[0]).searchParams.get(
      "version",
    );
    let { default: assetsManifest } = await import(
      pathToFileURL(
        path.join(cwd, "build/server/__vite_rsc_assets_manifest.js"),
      ).href
    );
    let { clientVersion: manifestClientVersion, ...versionedManifestValues } =
      assetsManifest;
    expect(manifestClientVersion).toBe(clientVersion);
    expect(clientVersion).toBe(
      await getClientVersion(JSON.stringify(versionedManifestValues)),
    );

    let currentResponse = await request.get(
      `${baseUrl}/other.manifest?version=${clientVersion}`,
    );
    expect(currentResponse.status()).toBe(200);

    await page.getByRole("link", { name: "Go to Other" }).click();
    await expect(page.locator("[data-location]")).toHaveText(
      "/other?token=abc123&ref=campaign#section1",
    );
    expect(documentRequests).toHaveLength(1);
  });

  test("preserves client versions when the client build does not write files", async () => {
    let cwd = await createProject(
      {
        ...getFiles(),
        "vite.config.ts": js`
          import { defineConfig } from "vite";
          import { unstable_reactRouterRSC as reactRouterRSC } from "@react-router/dev/vite";
          import react from "@vitejs/plugin-react";
          import rsc from "@vitejs/plugin-rsc";

          export default defineConfig({
            environments: {
              client: { build: { write: false } },
            },
            plugins: [
              reactRouterRSC({ __runningWithinTheReactRouterMonoRepo: true }),
              react(),
              rsc(),
            ],
          });
        `,
      },
      templateName,
    );
    expect(build({ cwd }).status).toBe(0);

    let { fetchServer } = await import(
      pathToFileURL(path.join(cwd, "build/server/index.js")).href
    );
    let staleResponse = await fetchServer(
      new Request("http://localhost/other.manifest?version=stale"),
    );
    expect(staleResponse.status).toBe(204);
    expect(staleResponse.headers.get("X-Remix-Reload-Document")).toBe("true");

    let manifests = await Promise.all(
      ["build/server", "build/server/__ssr_build"].map(async (directory) => {
        let { default: manifest } = await import(
          pathToFileURL(
            path.join(cwd, directory, "__vite_rsc_assets_manifest.js"),
          ).href
        );
        return manifest;
      }),
    );
    let { clientVersion, ...versionedManifestValues } = manifests[0];
    expect(clientVersion).toBe(
      await getClientVersion(JSON.stringify(versionedManifestValues)),
    );
    expect(manifests[1].clientVersion).toBe(clientVersion);

    let currentResponse = await fetchServer(
      new Request(`http://localhost/other.manifest?version=${clientVersion}`),
    );
    expect(currentResponse.status).toBe(200);
  });

  test("defers an eager discovery mismatch until navigation, then reloads the destination", async ({
    page,
    vitePreview,
  }) => {
    let files: Files = async () => getFiles();
    let { port } = await vitePreview(files, templateName);
    let baseUrl = `http://localhost:${port}`;
    let documentRequests = trackDocumentRequests(page);
    let manifestRequests = await interceptWithStaleClientVersion(page);
    let eagerMismatch = page.waitForResponse(
      (response) =>
        response.url().includes(".manifest") && response.status() === 204,
    );

    await page.goto(`${baseUrl}/`);
    await eagerMismatch;
    await expect.poll(() => manifestRequests.length).toBeGreaterThan(0);

    // An eager discovery mismatch should not disrupt the current document.
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
    expect(documentRequests).toHaveLength(1);

    await page.getByRole("link", { name: "Go to Other" }).click();

    await expect(page.locator("[data-location]")).toHaveText(
      "/other?token=abc123&ref=campaign#section1",
    );
    expect(page.url()).toBe(
      `${baseUrl}/other?token=abc123&ref=campaign#section1`,
    );
    expect(documentRequests).toHaveLength(2);
    expect(documentRequests[1]).toBe(
      `${baseUrl}/other?token=abc123&ref=campaign`,
    );
  });

  test("reloads when a prerendered RSC payload has a new client version", async ({
    page,
    vitePreview,
  }) => {
    let files: Files = async () => ({
      ...getFiles(),
      "react-router.config.ts": reactRouterConfig({
        ssr: false,
        prerender: ["/", "/other"],
      }),
      "app/root.tsx": js`
        import { Link, Outlet } from "react-router";

        export default function Root() {
          return (
            <html lang="en">
              <body>
                <Link to="/other">Go to Other</Link>
                <Outlet />
              </body>
            </html>
          );
        }
      `,
    });
    let { cwd, port } = await vitePreview(files, templateName);
    let baseUrl = `http://localhost:${port}`;
    let documentRequests = trackDocumentRequests(page);

    let { default: assetsManifest } = await import(
      pathToFileURL(
        path.join(cwd, "build/server/__vite_rsc_assets_manifest.js"),
      ).href
    );
    let clientVersion = assetsManifest.clientVersion as string;
    let newVersion = clientVersion === "deadbeef" ? "feedface" : "deadbeef";

    let replacedVersion = false;
    await page.route(/\/other\.rsc(?:\?|$)/, async (route) => {
      if (replacedVersion) {
        await route.continue();
        return;
      }

      replacedVersion = true;
      let response = await route.fetch();
      let source = await response.text();
      expect(source).toContain(clientVersion);
      await route.fulfill({
        response,
        body: source.replaceAll(clientVersion, newVersion),
      });
    });

    await page.goto(`${baseUrl}/`);
    let rscResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/other.rsc") && response.status() === 200,
    );

    await page.getByRole("link", { name: "Go to Other" }).click();
    await rscResponse;

    await expect(page.locator("[data-location]")).toHaveText("/other");
    expect(documentRequests).toHaveLength(2);
    expect(documentRequests[1]).toBe(`${baseUrl}/other`);
  });

  test("RSC payload recovery navigates to the explicit URL with its hash removed", async ({
    page,
    vitePreview,
  }) => {
    let { cwd, port } = await vitePreview(
      async () => ({
        "app/routes/page.tsx": `
          import { Link } from "react-router";

          export function loader() {
            return "Page data";
          }

          export default function Page() {
            return (
              <>
                <h1>Page</h1>
                <Link to="/page">Remove hash</Link>
              </>
            );
          }
        `,
      }),
      "rsc-vite-framework",
    );
    let url = `http://localhost:${port}/page`;
    let { default: manifest } = await import(
      pathToFileURL(
        path.join(cwd, "build/server/__vite_rsc_assets_manifest.js"),
      ).href
    );
    let clientVersion = manifest.clientVersion as string;
    let staleVersion = clientVersion === "deadbeef" ? "feedface" : "deadbeef";

    let documents = trackDocumentRequests(page);
    await page.route(/\/page\.rsc(?:\?|$)/, async (route) => {
      let response = await route.fetch();
      let source = await response.text();
      expect(source).toContain(clientVersion);
      await route.fulfill({
        response,
        body: source.replaceAll(clientVersion, staleVersion),
      });
    });

    await page.goto(url + "#settings");
    await page.waitForFunction(
      () => (window as any).__reactRouterDataRouter?.state.initialized,
    );
    let rscResponse = page.waitForResponse(
      (response) => /\/page\.rsc(?:\?|$)/.test(response.url()) && response.ok(),
    );
    await page.getByRole("link", { name: "Remove hash" }).click();
    await rscResponse;
    await expect.poll(() => documents.length).toBe(2);
    await expect(page).toHaveURL(url);
  });

  test("reloads the current document and preserves its fragment when a server function rerender has a new client version", async ({
    page,
    vitePreview,
  }) => {
    let files: Files = async () => getServerFunctionFiles();
    let { cwd, port } = await vitePreview(files, templateName);
    let documentUrl = `http://localhost:${port}/?view=preview`;
    let pageUrl = `${documentUrl}#counter`;
    let documentGets = trackDocumentRequests(page);

    let { default: assetsManifest } = await import(
      pathToFileURL(
        path.join(cwd, "build/server/__vite_rsc_assets_manifest.js"),
      ).href
    );
    let clientVersion = assetsManifest.clientVersion as string;
    let newVersion = clientVersion === "deadbeef" ? "feedface" : "deadbeef";

    await page.goto(pageUrl);
    let increment = page.getByRole("button", { name: "Increment" });
    await increment.click();
    await expect(page.locator("output")).toHaveText("1");
    expect(documentGets).toEqual([documentUrl]);

    await page.route(documentUrl, async (route) => {
      let request = route.request();
      if (request.method() !== "POST" || !request.headers()["rsc-action-id"]) {
        await route.continue();
        return;
      }

      let response = await route.fetch();
      let source = await response.text();
      expect(source).toContain(clientVersion);
      await route.fulfill({
        response,
        body: source.replaceAll(clientVersion, newVersion),
      });
    });

    await Promise.all([
      page.waitForResponse((response) => {
        let request = response.request();
        return (
          request.method() === "POST" && !!request.headers()["rsc-action-id"]
        );
      }),
      increment.click(),
    ]);

    await expect.poll(() => documentGets).toEqual([documentUrl, documentUrl]);
    await expect(page.locator("output")).toHaveText("0");
    await expect(page).toHaveURL(pageUrl);
  });

  test("renders an error when a server function rerender mismatch already reloaded for the same client version", async ({
    page,
    vitePreview,
  }) => {
    let files: Files = async () => getServerFunctionFiles();
    let { cwd, port } = await vitePreview(files, templateName);
    let baseUrl = `http://localhost:${port}`;
    let documentRequests = trackDocumentRequests(page);
    let { default: assetsManifest } = await import(
      pathToFileURL(
        path.join(cwd, "build/server/__vite_rsc_assets_manifest.js"),
      ).href
    );
    let clientVersion = assetsManifest.clientVersion as string;
    let newVersion = clientVersion === "deadbeef" ? "feedface" : "deadbeef";

    await page.goto(`${baseUrl}/`);
    let increment = page.getByRole("button", { name: "Increment" });
    await expect(increment).toBeEnabled();

    await page.route(`${baseUrl}/`, async (route) => {
      let request = route.request();
      if (request.method() !== "POST" || !request.headers()["rsc-action-id"]) {
        await route.continue();
        return;
      }

      let response = await route.fetch();
      let source = await response.text();
      expect(source).toContain(clientVersion);
      await route.fulfill({
        response,
        body: source.replaceAll(clientVersion, newVersion),
      });
    });
    await page.evaluate((version) => {
      sessionStorage.setItem("react-router-manifest-version", version);
    }, clientVersion);

    await increment.click();

    await expect(page.locator("[data-error]")).toHaveText(
      "Unable to discover routes due to manifest version mismatch.",
    );
    expect(documentRequests).toHaveLength(1);
  });

  test("renders an error when manifest discovery already reloaded for the same client version", async ({
    page,
    vitePreview,
  }) => {
    let files: Files = async () => getFiles();
    let { port } = await vitePreview(files, templateName);
    let baseUrl = `http://localhost:${port}`;
    let documentRequests = trackDocumentRequests(page);
    let manifestRequests = await interceptWithStaleClientVersion(page);
    let eagerMismatch = page.waitForResponse(
      (response) =>
        response.url().includes(".manifest") && response.status() === 204,
    );

    await page.goto(`${baseUrl}/`);
    await eagerMismatch;
    await expect.poll(() => manifestRequests.length).toBeGreaterThan(0);

    let clientVersion = new URL(manifestRequests[0]).searchParams.get(
      "version",
    );
    await page.evaluate((version) => {
      sessionStorage.setItem("react-router-manifest-version", version!);
    }, clientVersion);

    await page.getByRole("link", { name: "Go to Other" }).click();
    await expect.poll(() => manifestRequests.length).toBeGreaterThan(1);
    await expect(page.locator("[data-error]")).toHaveText(
      "Unable to discover routes due to manifest version mismatch.",
    );
    await expect(page.locator("[data-navigation-state]")).toHaveText("idle");
    await expect(page.locator("[data-location]")).toHaveCount(0);
    expect(documentRequests).toHaveLength(1);
  });

  test("renders an error when an RSC payload mismatch already reloaded for the same client version", async ({
    page,
    vitePreview,
  }) => {
    let files: Files = async () => ({
      ...getFiles(),
      "react-router.config.ts": reactRouterConfig({
        ssr: false,
        prerender: ["/", "/other"],
      }),
    });
    let { cwd, port } = await vitePreview(files, templateName);
    let baseUrl = `http://localhost:${port}`;
    let documentRequests = trackDocumentRequests(page);
    let { default: assetsManifest } = await import(
      pathToFileURL(
        path.join(cwd, "build/server/__vite_rsc_assets_manifest.js"),
      ).href
    );
    let clientVersion = assetsManifest.clientVersion as string;
    let newVersion = clientVersion === "deadbeef" ? "feedface" : "deadbeef";

    await page.route(/\/other\.rsc(?:\?|$)/, async (route) => {
      let response = await route.fetch();
      let source = await response.text();
      expect(source).toContain(clientVersion);
      await route.fulfill({
        response,
        body: source.replaceAll(clientVersion, newVersion),
      });
    });

    await page.goto(`${baseUrl}/`);
    await page.evaluate((version) => {
      sessionStorage.setItem("react-router-manifest-version", version);
    }, clientVersion);

    await page.getByRole("link", { name: "Go to Other" }).click();

    await expect(page.locator("[data-error]")).toHaveText(
      "Unable to decode RSC response",
    );
    await expect(page.locator("[data-error-cause]")).toHaveText(
      "Unable to discover routes due to manifest version mismatch.",
    );
    await expect(page.locator("[data-navigation-state]")).toHaveText("idle");
    await expect(page.locator("[data-location]")).toHaveCount(0);
    expect(documentRequests).toHaveLength(1);
  });
});

async function getClientVersion(source: string) {
  let digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(source),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 8);
}
