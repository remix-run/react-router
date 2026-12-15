import { expect, type Page } from "@playwright/test";

import {
  createAppFixture,
  createFixture,
  css,
  js,
} from "./helpers/create-fixture.js";
import { PlaywrightFixture } from "./helpers/playwright-fixture.js";
import {
  createEditor,
  type Files,
  reactRouterConfig,
  test,
  viteConfig,
} from "./helpers/vite.js";

const appFiles = {
  "app/root.tsx": js`
    import { Link, Links, Outlet, Scripts } from "react-router";

    export default function Root() {
      return (
        <html>
          <head><Links crossOrigin="anonymous" /></head>
          <body>
            <Link to="/prefetched" prefetch="intent">Prefetched</Link>
            <Link to="/other">Other</Link>
            <p data-hmr>HMR 0</p>
            <Outlet />
            <Scripts />
          </body>
        </html>
      );
    }
  `,
  "app/routes/_index.tsx": js`
    export default function Index() {
      return <h1>Home</h1>;
    }
  `,
  "app/routes/prefetched.tsx": js`
    import "../prefetched-side-effect.css";
    import styles from "../prefetched-links.css?url";

    export function links() {
      return [{ rel: "stylesheet", href: styles }];
    }

    export default function Prefetched() {
      return <h1>Prefetched</h1>;
    }
  `,
  "app/prefetched-side-effect.css": css`
    h1 {
      color: blue;
    }
  `,
  "app/prefetched-links.css": css`
    h1 {
      background: red;
    }
  `,
  "app/routes/other.tsx": js`
    import "../other-side-effect.css";
    import styles from "../other-links.css?url";

    export function links() {
      return [{ rel: "stylesheet", href: styles }];
    }

    export default function Other() {
      return <h1>Other</h1>;
    }
  `,
  "app/other-side-effect.css": css`
    h1 {
      color: green;
    }
  `,
  "app/other-links.css": css`
    h1 {
      background: yellow;
    }
  `,
};

type AddedLink = { rel: string; href: string; crossOrigin: string | null };

// Record every `<link>` added to the document for one of the route
// stylesheets (both the `links()` stylesheets and the route's CSS imports),
// including the short-lived preloads which are removed once they load
async function recordAddedStylesheetLinks(page: Page) {
  await page.addInitScript(() => {
    let links: AddedLink[] = [];
    (window as any).__addedStylesheetLinks = links;
    new MutationObserver((records) => {
      for (let record of records) {
        for (let node of Array.from(record.addedNodes)) {
          if (
            node instanceof HTMLLinkElement &&
            (node.rel === "stylesheet" || node.as === "style") &&
            /(prefetched|other)/.test(node.href)
          ) {
            links.push({
              rel: node.rel,
              href: new URL(node.href).pathname,
              crossOrigin: node.crossOrigin,
            });
          }
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });

  let preloadMismatches: string[] = [];
  page.on("console", (msg) => {
    // Chromium warns when it can't reuse a preload because the CORS mode of the
    // preload doesn't match the eventual request
    if (/A preload for .* is found, but is not used/.test(msg.text())) {
      preloadMismatches.push(msg.text());
    }
  });

  return {
    preloadMismatches,
    getLinks: (): Promise<AddedLink[]> =>
      page.evaluate(() => (window as any).__addedStylesheetLinks),
  };
}

async function expectMatchingCrossOrigin(page: Page) {
  let { preloadMismatches, getLinks } = await recordAddedStylesheetLinks(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();

  // <Link prefetch> stylesheet prefetches
  await page.getByRole("link", { name: "Prefetched" }).hover();
  await expect(
    page.locator("link[rel='prefetch'][as='style']").first(),
  ).toHaveAttribute("crossorigin", "anonymous");

  // Stylesheet preloads during navigations, with and without a prior prefetch
  await page.getByRole("link", { name: "Prefetched" }).click();
  await expect(page.getByRole("heading", { name: "Prefetched" })).toBeVisible();
  await page.getByRole("link", { name: "Other" }).click();
  await expect(page.getByRole("heading", { name: "Other" })).toBeVisible();

  let links = await getLinks();
  expect(links.map((link) => link.rel)).toEqual(
    expect.arrayContaining(["prefetch", "preload", "stylesheet"]),
  );
  expect(links.filter((link) => link.crossOrigin !== "anonymous")).toEqual([]);
  expect(preloadMismatches).toEqual([]);
  return links;
}

test.describe("<Links crossOrigin>", () => {
  test("applies to client-side stylesheet preloads and prefetches in production", async ({
    page,
  }) => {
    let fixture = await createFixture({ files: appFiles });
    let appFixture = await createAppFixture(fixture);

    try {
      let app = new PlaywrightFixture(appFixture, page);
      await app.goto("/", true);
      let links = await expectMatchingCrossOrigin(page);

      // Make sure the stylesheets for the route's CSS imports were covered by
      // the checks above - they're only split out into their own files in
      // production builds
      expect(
        links.filter(
          (link) => link.rel === "stylesheet" && !link.href.includes("-links"),
        ).length,
      ).toBeGreaterThan(0);
    } finally {
      appFixture.close();
    }
  });

  test("applies to stylesheet preloads for the initial routes in SPA mode", async ({
    page,
  }) => {
    let fixture = await createFixture({
      spaMode: true,
      files: {
        ...appFiles,
        "react-router.config.ts": reactRouterConfig({ ssr: false }),
        // `<Links>` must be in the root `Layout` to render before the initial
        // child routes are loaded in SPA mode
        "app/root.tsx": js`
          import { Links, Outlet, Scripts } from "react-router";

          export function Layout({ children }) {
            return (
              <html>
                <head><Links crossOrigin="anonymous" /></head>
                <body>
                  {children}
                  <Scripts />
                </body>
              </html>
            );
          }

          export function HydrateFallback() {
            return <p>Loading...</p>;
          }

          export default function Root() {
            return <Outlet />;
          }
        `,
      },
    });
    let appFixture = await createAppFixture(fixture);

    try {
      // The initial child routes are loaded (and their stylesheets preloaded)
      // on the client, after the root `Layout` has rendered `<Links>`
      let { preloadMismatches, getLinks } =
        await recordAddedStylesheetLinks(page);
      let app = new PlaywrightFixture(appFixture, page);
      await app.goto("/other", true);
      await expect(page.getByRole("heading", { name: "Other" })).toBeVisible();

      let links = await getLinks();
      expect(links.map((link) => link.rel)).toEqual(
        expect.arrayContaining(["preload", "stylesheet"]),
      );
      expect(links.filter((link) => link.crossOrigin !== "anonymous")).toEqual(
        [],
      );
      expect(preloadMismatches).toEqual([]);
    } finally {
      appFixture.close();
    }
  });

  test("applies to client-side stylesheet preloads and prefetches in development, including after HMR", async ({
    page,
    dev,
  }) => {
    let files: Files = async ({ port }) => ({
      ...appFiles,
      "vite.config.ts": await viteConfig.basic({ port }),
    });
    let { cwd, port } = await dev(files);

    await page.goto(`http://localhost:${port}/`);
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
    await expectMatchingCrossOrigin(page);

    // Routes are recreated after HMR and should still use the recorded value
    let { preloadMismatches, getLinks } =
      await recordAddedStylesheetLinks(page);
    await page.goto(`http://localhost:${port}/`);
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();

    let edit = createEditor(cwd);
    await edit("app/root.tsx", (contents) =>
      contents.replace("HMR 0", "HMR 1"),
    );
    await expect(page.locator("[data-hmr]")).toHaveText("HMR 1");

    await page.getByRole("link", { name: "Other" }).click();
    await expect(page.getByRole("heading", { name: "Other" })).toBeVisible();

    let links = await getLinks();
    expect(links.map((link) => link.rel)).toEqual(
      expect.arrayContaining(["preload", "stylesheet"]),
    );
    expect(links.filter((link) => link.crossOrigin !== "anonymous")).toEqual(
      [],
    );
    expect(preloadMismatches).toEqual([]);
  });
});
