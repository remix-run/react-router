import { test, expect } from "@playwright/test";
import { PassThrough } from "node:stream";

import {
  createAppFixture,
  createFixture as createFixtureBase,
  js,
} from "./helpers/create-fixture.js";
import type { AppFixture, Fixture } from "./helpers/create-fixture.js";
import { PlaywrightFixture } from "./helpers/playwright-fixture.js";
import { reactRouterConfig as reactRouterConfigBase } from "./helpers/vite.js";

function getFiles() {
  return {
    "app/root.tsx": js`
      import * as React from "react";
      import { Link, Links, Meta, Outlet, Scripts } from "react-router";
      export default function Root() {
        let id = React.useId();
        React.useEffect(() => { window.hydratedId = id; }, [id]);
        let [showLink, setShowLink] = React.useState(false);
        return (
          <html lang="en">
            <head>
              <meta name="use-id" content={id} />
              <Meta />
              <Links />
            </head>
            <body>
              <Link to="/">Home</Link><br/>
              <Link to="/a">/a</Link><br/>
              <button onClick={() => setShowLink(true)}>Show Link</button>
              {showLink ? <Link to="/a/b">/a/b</Link> : null}
              <Outlet />
              <Scripts />
            </body>
          </html>
        );
      }
    `,

    "app/routes/_index.tsx": js`
      export default function Index() {
        return <h1 id="index">Index</h1>
      }
    `,

    "app/routes/a.tsx": js`
      import { Link, Outlet, useLoaderData } from "react-router";
      export function loader({ request }) {
        return { message: "A LOADER" };
      }
      export default function Index() {
        let data = useLoaderData();
        return (
          <>
            <h1 id="a">A: {data.message}</h1>
            <Link to="/a/b">/a/b</Link>
            <Outlet/>
          </>
        )
      }
    `,
    "app/routes/a.b.tsx": js`
      import { Outlet, useLoaderData } from "react-router";
      export function loader({ request }) {
        return { message: "B LOADER" };
      }
      export default function Index() {
        let data = useLoaderData();
        return (
          <>
            <h2 id="b">B: {data.message}</h2>
            <Outlet/>
          </>
        )
      }
    `,
    "app/routes/a.b.c.tsx": js`
      import { Outlet, useLoaderData } from "react-router";
      export function loader({ request }) {
        return { message: "C LOADER" };
      }
      export default function Index() {
        let data = useLoaderData();
        return <h3 id="c">C: {data.message}</h3>
      }
    `,
  };
}

test("switches to initial discovery above the pathname work limit", async ({
  page,
}) => {
  let fixture = await createFixtureBase({
    files: {
      ...getFiles(),
      "app/routes/$.tsx": js`
        export default function Splat() {
          return <h1>Sample page</h1>;
        }
      `,
    },
  });
  let appFixture = await createAppFixture(fixture);
  let app = new PlaywrightFixture(appFixture, page);

  try {
    let response = await app.goto(
      `/${Array.from({ length: 60 }, (_, i) => i % 10).join("/")}`,
    );
    expect(response.status()).toBe(200);
    expect(
      await page.evaluate(
        () => (window as any).__reactRouterContext.routeDiscovery.mode,
      ),
    ).toBe("lazy");

    response = await app.goto(
      `/${Array.from({ length: 70 }, (_, i) => i % 10).join("/")}`,
    );
    expect(response.status()).toBe(200);
    expect(
      await page.evaluate(
        () => (window as any).__reactRouterContext.routeDiscovery.mode,
      ),
    ).toBe("initial");
  } finally {
    await appFixture.close();
  }
});

for (let customDiscovery of [false, true]) {
  test(`discovers all routes when links exceed the manifest matching budget (custom discovery: ${customDiscovery})`, async ({
    page,
  }) => {
    let count = 200;
    let hookImport = customDiscovery
      ? 'import { unstable_useRouteDiscovery } from "react-router";'
      : "";
    let hookCall = customDiscovery
      ? "let { state } = unstable_useRouteDiscovery();"
      : "";
    let stateOutput = customDiscovery
      ? '<output id="discovery-state">{state}</output>'
      : "";
    let files: Record<string, string> = {
      "react-router.config.ts": reactRouterConfigBase({
        future: { unstable_customRouteDiscovery: customDiscovery },
      }),
      "app/root.tsx": js`
        import { Links, Meta, Outlet, Scripts } from "react-router";
        export default function Root() {
          return (
            <html lang="en">
              <head><Meta /><Links /></head>
              <body><Outlet /><Scripts /></body>
            </html>
          );
        }
      `,
      "app/routes/_index.tsx": js`
        import { useState } from "react";
        import { Link } from "react-router";
        ${hookImport}
        export default function Index() {
          let [show, setShow] = useState(false);
          ${hookCall}
          return (
            <>
              <h1>Index</h1>
              ${stateOutput}
              <button onClick={() => setShow(true)}>Show link</button>
              {show ? <Link to="/unlinked">Unlinked</Link> : null}
              {Array.from({ length: ${count} }, (_, i) => (
                <Link key={i} to={"/r" + i}>{"Link " + i}</Link>
              ))}
            </>
          );
        }
      `,
      "app/routes/unlinked.tsx": js`
        export default function Unlinked() {
          return <h1>Unlinked</h1>;
        }
      `,
    };
    for (let i = 0; i < count; i++) {
      files[`app/routes/r${i}.tsx`] = js`
        export default function Route() {
          return <h1>Route ${i}</h1>;
        }
      `;
    }
    let fixture = await createFixtureBase({ files });
    let appFixture = await createAppFixture(fixture);
    let app = new PlaywrightFixture(appFixture, page);

    try {
      let manifestResponse = page.waitForResponse(
        (response) => new URL(response.url()).pathname === "/__manifest",
      );
      await app.goto("/", true);
      let manifest = await (await manifestResponse).json();
      expect(Object.keys(manifest)).toContain("routes/unlinked");
      expect(Object.keys(manifest)).toContain(`routes/r${count - 1}`);
      if (customDiscovery) {
        await expect(page.locator("#discovery-state")).toHaveText("complete");
      }

      let manifestRequests: string[] = [];
      page.on("request", (request) => {
        if (new URL(request.url()).pathname === "/__manifest") {
          manifestRequests.push(request.url());
        }
      });
      // Revealing a link to a route outside the initial batch must not trigger discovery
      await page.getByRole("button", { name: "Show link" }).click();
      await expect(page.getByRole("link", { name: "Unlinked" })).toBeVisible();
      // Let the debounced discovery scan run before asserting no requests
      await page.waitForTimeout(500);
      expect(manifestRequests).toEqual([]);

      await page.getByRole("link", { name: "Unlinked" }).click();
      await expect(
        page.getByRole("heading", { name: "Unlinked" }),
      ).toBeVisible();
      expect(manifestRequests).toEqual([]);
    } finally {
      await appFixture.close();
    }
  });
}

for (let customDiscovery of [false, true]) {
  test.describe(`Fog of War (custom discovery: ${customDiscovery})`, () => {
    testFogOfWar(customDiscovery);
  });
}

function testFogOfWar(unstable_customRouteDiscovery: boolean) {
  let reactRouterConfig = (
    config: Parameters<typeof reactRouterConfigBase>[0] = {},
  ) =>
    reactRouterConfigBase({
      ...config,
      future: { ...config.future, unstable_customRouteDiscovery },
    });
  let createFixture = (init: Parameters<typeof createFixtureBase>[0]) =>
    createFixtureBase({
      ...init,
      files: {
        "react-router.config.ts": reactRouterConfig(),
        ...init.files,
      },
    });
  let oldConsoleError: typeof console.error;

  test.beforeEach(() => {
    oldConsoleError = console.error;
  });

  test.afterEach(() => {
    console.error = oldConsoleError;
  });

  test("loads minimal manifest on initial load", async ({ page }) => {
    let fixture = await createFixture({
      files: {
        ...getFiles(),
        "app/entry.client.tsx": js`
          import { HydratedRouter } from "react-router/dom";
          import { startTransition, StrictMode } from "react";
          import { hydrateRoot } from "react-dom/client";
          startTransition(() => {
            hydrateRoot(
              document,
              <StrictMode>
                <HydratedRouter discover={"none"} />
              </StrictMode>
            );
          });
        `,
      },
    });
    let appFixture = await createAppFixture(fixture);
    let app = new PlaywrightFixture(appFixture, page);
    try {
      let res = await fixture.requestDocument("/");
      let html = await res.text();

      expect(html).toContain("window.__reactRouterManifest = {");
      expect(html).not.toContain(
        '<link rel="modulepreload" href="/assets/manifest-',
      );
      expect(html).toContain('"root": {');
      expect(html).toContain('"routes/_index": {');
      expect(html).not.toContain('"routes/a"');

      let serverId = html.match(/<meta name="use-id" content="([^"]+)"/)?.[1];
      expect(serverId).toBeTruthy();
      let errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      // Linking to A loads A and succeeds
      await app.goto("/", true);
      await expect(page.locator('meta[name="use-id"]')).toHaveAttribute(
        "content",
        serverId!,
      );
      await expect
        .poll(() => page.evaluate(() => (window as any).hydratedId))
        .toBe(serverId);
      expect(errors).toEqual([]);
      await app.clickLink("/a");
      await page.waitForSelector("#a");
      expect(await app.getHtml("#a")).toBe(`<h1 id="a">A: A LOADER</h1>`);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toContain("routes/a");
    } finally {
      await appFixture.close();
    }
  });

  test.describe("default root fixture", () => {
    let fixture: Fixture;
    let appFixture: AppFixture;

    test.beforeAll(async () => {
      fixture = await createFixture({ files: getFiles() });
      appFixture = await createAppFixture(fixture);
    });

    test.afterAll(() => {
      appFixture?.close();
    });

    test("prefetches initially rendered links", async ({ page }) => {
      let app = new PlaywrightFixture(appFixture, page);

      await app.goto("/", true);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/_index", "routes/a"]);

      await app.clickLink("/a");
      await page.waitForSelector("#a");
      expect(await app.getHtml("#a")).toBe(`<h1 id="a">A: A LOADER</h1>`);
    });

    test("prefetches links rendered via navigations", async ({ page }) => {
      let app = new PlaywrightFixture(appFixture, page);

      await app.goto("/", true);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/_index", "routes/a"]);

      await app.clickLink("/a");
      await page.waitForSelector("#a");

      await page.waitForFunction(
        () => (window as any).__reactRouterManifest.routes["routes/a.b"],
      );

      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/_index", "routes/a", "routes/a.b"]);
    });

    test("prefetches links rendered via in-page stateful updates", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture, page);

      await app.goto("/", true);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/_index", "routes/a"]);

      await app.clickElement("button");
      await page.waitForFunction(
        () => (window as any).__reactRouterManifest.routes["routes/a.b"],
      );

      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/_index", "routes/a", "routes/a.b"]);
    });
  });

  test.describe("bare root fixture", () => {
    let fixture: Fixture;
    let appFixture: AppFixture;

    test.beforeAll(async () => {
      fixture = await createFixture({
        files: {
          "app/root.tsx": js`
            import { Links, Meta, Outlet, Scripts } from "react-router";
            export default function Root() {
              return (
                <html lang="en">
                  <head>
                    <Meta />
                    <Links />
                  </head>
                  <body>
                    <Outlet />
                    <Scripts />
                  </body>
                </html>
              );
            }
          `,
          "app/routes/_index.tsx": js`
            export default function Index() {
              return <h1 id="index">Index</h1>;
            }
          `,

          // opt-in discovery
          "app/routes/opt-in.tsx": js`
            import * as React from "react";
            import { Link } from "react-router";
            export default function OptIn() {
              let [discover, setDiscover] = React.useState(false);
              return (
                <>
                  <Link to="/opt-in-a" discover={discover ? "render" : "none"}>/opt-in-a</Link>
                  <button onClick={() => setDiscover(true)}>Toggle</button>
                </>
              );
            }
          `,
          "app/routes/opt-in-a.tsx": js`
            export default function OptInA() {
              return <h1 id="a">A</h1>;
            }
          `,

          // discover="none"
          "app/routes/no-discover-start.tsx": js`
            import { Link } from "react-router";
            export default function NoDiscoverStart() {
              return <Link to="/no-discover">/no-discover</Link>;
            }
          `,
          "app/routes/no-discover.tsx": js`
            import { Link, Outlet, useLoaderData } from "react-router";
            export function loader() {
              return { message: "A LOADER" };
            }
            export default function NoDiscover() {
              let data = useLoaderData();
              return (
                <>
                  <h1 id="a">A: {data.message}</h1>
                  <Link to="/no-discover/b" discover="none">/no-discover/b</Link>
                  <Outlet />
                </>
              );
            }
          `,
          "app/routes/no-discover.b.tsx": js`
            import { useLoaderData } from "react-router";
            export function loader() {
              return { message: "B LOADER" };
            }
            export default function NoDiscoverB() {
              let data = useLoaderData();
              return <h2 id="b">B: {data.message}</h2>;
            }
          `,

          // form initial discovery
          "app/routes/form-initial.tsx": js`
            import { Form } from "react-router";
            export default function FormInitial() {
              return (
                <Form method="post" action="/form-initial-target">
                  <button type="submit">Submit</button>
                </Form>
              );
            }
          `,
          "app/routes/form-initial-target.tsx": js`
            import { useActionData } from "react-router";
            export function action() {
              return { message: "A ACTION" };
            }
            export default function FormInitialTarget() {
              let actionData = useActionData();
              return <h1 id="a">A: {actionData.message}</h1>;
            }
          `,

          // form navigation discovery
          "app/routes/form-nav.tsx": js`
            import { Link, Outlet } from "react-router";
            export default function FormNav() {
              return (
                <>
                  <Link to="/form-nav/a">/form-nav/a</Link>
                  <Outlet />
                </>
              );
            }
          `,
          "app/routes/form-nav.a.tsx": js`
            import { Form, Outlet } from "react-router";
            export default function FormNavA() {
              return (
                <>
                  <Form method="post" action="/form-nav/a/b">
                    <button type="submit">Submit</button>
                  </Form>
                  <Outlet />
                </>
              );
            }
          `,
          "app/routes/form-nav.a.b.tsx": js`
            export default function FormNavAB() {
              return <h2 id="b">B</h2>;
            }
          `,

          // deep root index prefetch
          "app/routes/deep.tsx": js`
            import { Link } from "react-router";
            export default function Component() {
              return (
                <>
                  <h1>Deep</h1>
                  <Link to="/" discover="none">Home</Link>
                </>
              );
            }
          `,

          // ancestor index children
          "app/routes/parent.tsx": js`
            import { Link, Outlet } from "react-router";
            export default function Component() {
              return (
                <>
                  <nav>
                    <Link to="/parent" discover="none">Parent Index</Link>
                    <Link to="/parent/child" discover="none">Child Index</Link>
                  </nav>
                  <h1 id="parent">Parent</h1>
                  <Outlet />
                </>
              );
            }
          `,
          "app/routes/parent._index.tsx": js`
            export default function Component() {
              return <h2 id="parent-index">Parent Index</h2>;
            }
          `,
          "app/routes/parent.child.tsx": js`
            import { Outlet } from "react-router";
            export default function Component() {
              return (
                <>
                  <h2 id="child">Child</h2>
                  <Outlet />
                </>
              );
            }
          `,
          "app/routes/parent.child._index.tsx": js`
            export default function Component() {
              return <h3 id="child-index">Child Index</h3>;
            }
          `,
          "app/routes/parent.child.grandchild.tsx": js`
            export default function Component() {
              return <h3 id="grandchild">Grandchild</h3>;
            }
          `,

          // ancestor pathless children
          "app/routes/pathless.tsx": js`
            import { Link, Outlet } from "react-router";
            export default function Component() {
              return (
                <>
                  <nav>
                    <Link to="/pathless" discover="none">Parent Index</Link>
                    <Link to="/pathless/child2" discover="none">Child2</Link>
                  </nav>
                  <h1 id="parent">Parent</h1>
                  <Outlet />
                </>
              );
            }
          `,
          "app/routes/pathless.child.tsx": js`
            export default function Component() {
              return <h2 id="child">Child</h2>;
            }
          `,
          "app/routes/pathless._a.tsx": js`
            import { Outlet } from "react-router";
            export default function Component() {
              return <div id="a"><Outlet /></div>;
            }
          `,
          "app/routes/pathless._a._b._index.tsx": js`
            export default function Component() {
              return <h2 id="parent-index">Parent Pathless Index</h2>;
            }
          `,
          "app/routes/pathless._a._b.tsx": js`
            import { Outlet } from "react-router";
            export default function Component() {
              return <div id="b"><Outlet /></div>;
            }
          `,
          "app/routes/pathless._a._b.child2.tsx": js`
            export default function Component() {
              return <h2 id="child2">Child 2</h2>;
            }
          `,

          // URL too large
          "app/routes/too-large.tsx": js`
            import { Link } from "react-router";
            export default function TooLarge() {
              return (
                <>
                  <h1 id="index">Index</h1>
                  <Link to="/too-large-a">/too-large-a</Link>
                  {/* 400 links * ~19 chars per link > our 7198 char URL limit */}
                  {...new Array(400).fill(null).map((_, i) => (
                    <Link key={i} to={"/dummy-link-" + i}>{i}</Link>
                  ))}
                </>
              );
            }
          `,
          "app/routes/too-large-a.tsx": js`
            import { useLoaderData } from "react-router";
            export function loader() {
              return { message: "A LOADER" };
            }
            export default function TooLargeA() {
              let data = useLoaderData();
              return <h1 id="a">A: {data.message}</h1>;
            }
          `,

          // cachebuster version param
          "app/routes/cachebuster.tsx": js`
            import { Link } from "react-router";
            export default function Cachebuster() {
              return (
                <>
                  <h1 id="index">Index</h1>
                  <Link to="/cb-a">/cb-a</Link>
                  <Link to="/cb-b">/cb-b</Link>
                </>
              );
            }
          `,

          // sorted url params
          "app/routes/sort-params.tsx": js`
            import { Link } from "react-router";
            export default function SortParams() {
              return (
                <>
                  <h1 id="index">Index</h1>
                  <Link to="/sp-a">/sp-a</Link>
                  <Link to="/sp-c">/sp-c</Link>
                  <Link to="/sp-e">/sp-e</Link>
                  <Link to="/sp-g">/sp-g</Link>
                  <Link to="/sp-f">/sp-f</Link>
                  <Link to="/sp-d">/sp-d</Link>
                  <Link to="/sp-b">/sp-b</Link>
                </>
              );
            }
          `,

          // back to back interrupted navigations
          "app/routes/interrupt.tsx": js`
            import { Outlet, useLoaderData, useNavigate } from "react-router";
            export function loader() {
              return { message: "A LOADER" };
            }
            export default function Interrupt() {
              let data = useLoaderData();
              let navigate = useNavigate();
              return (
                <>
                  <h1 id="a">A: {data.message}</h1>
                  <button data-link onClick={async () => {
                    navigate("/interrupt/b");
                    setTimeout(() => navigate("/interrupt/b"), 0);
                  }}>
                    /interrupt/b
                  </button>
                  <Outlet />
                </>
              );
            }
          `,
          "app/routes/interrupt.b.tsx": js`
            import { useLoaderData } from "react-router";
            export function loader() {
              return { message: "B LOADER" };
            }
            export default function InterruptB() {
              let data = useLoaderData();
              return <h2 id="b">B: {data.message}</h2>;
            }
          `,

          // ancestor index routes on navigations
          "app/routes/anc-nav.tsx": js`
            import { Link, Outlet } from "react-router";
            export default function AncNav() {
              return (
                <>
                  <Link to="/anc-nav" discover="none">Home</Link><br/>
                  <Link to="/anc-nav/a" discover="none">/anc-nav/a</Link><br/>
                  <Link to="/anc-nav/a/b" discover="none">/anc-nav/a/b</Link><br/>
                  <Link to="/anc-nav/a/b/c" discover="none">/anc-nav/a/b/c</Link><br/>
                  <Outlet />
                </>
              );
            }
          `,
          "app/routes/anc-nav.a.tsx": js`
            import { Outlet, useLoaderData } from "react-router";
            export function loader() {
              return { message: "A LOADER" };
            }
            export default function AncNavA() {
              let data = useLoaderData();
              return (
                <>
                  <h1 id="a">A: {data.message}</h1>
                  <Outlet />
                </>
              );
            }
          `,
          "app/routes/anc-nav.a._index.tsx": js`
            export default function Index() {
              return <h3 id="a-index">A INDEX</h3>;
            }
          `,
          "app/routes/anc-nav.a.b.tsx": js`
            import { Outlet, useLoaderData } from "react-router";
            export function loader() {
              return { message: "B LOADER" };
            }
            export default function AncNavAB() {
              let data = useLoaderData();
              return (
                <>
                  <h2 id="b">B: {data.message}</h2>
                  <Outlet />
                </>
              );
            }
          `,
          "app/routes/anc-nav.a.b._index.tsx": js`
            export default function Index() {
              return <h3 id="b-index">B INDEX</h3>;
            }
          `,
          "app/routes/anc-nav.a.b.c.tsx": js`
            import { useLoaderData } from "react-router";
            export function loader() {
              return { message: "C LOADER" };
            }
            export default function AncNavABC() {
              let data = useLoaderData();
              return <h3 id="c">C: {data.message}</h3>;
            }
          `,

          // manifest version mismatch reload preserving query & hash
          "app/routes/mismatch-reload.tsx": js`
            import { Link, useLocation } from "react-router";
            export default function MismatchReload() {
              const location = useLocation();
              return (
                <div>
                  <h1>Home</h1>
                  <p data-location>Location: {location.pathname + location.search + location.hash}</p>
                  <Link to="/mismatch-other?token=abc123&ref=campaign#section1">Go to Other</Link>
                </div>
              );
            }
          `,
          "app/routes/mismatch-other.tsx": js`
            import { useLocation } from "react-router";
            export default function MismatchOther() {
              const location = useLocation();
              return (
                <div>
                  <h1>Other Page</h1>
                  <p data-location2>Location: {location.pathname + location.search + location.hash}</p>
                </div>
              );
            }
          `,
        },
      });
      appFixture = await createAppFixture(fixture);
    });

    test.afterAll(() => {
      appFixture?.close();
    });

    test("prefetches links who opt-into [data-discover] via an in-page stateful update", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture, page);

      await app.goto("/opt-in", true);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/opt-in", "routes/_index"]);

      await app.clickElement("button");
      await page.waitForFunction(
        () => (window as any).__reactRouterManifest.routes["routes/opt-in-a"],
      );

      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/opt-in", "routes/_index", "routes/opt-in-a"]);
    });

    test('does not prefetch links with discover="none"', async ({ page }) => {
      let app = new PlaywrightFixture(appFixture, page);

      await app.goto("/no-discover-start", true);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/no-discover-start",
        "routes/_index",
        "routes/no-discover",
      ]);

      await app.clickLink("/no-discover");
      await page.waitForSelector("#a");
      await new Promise((resolve) => setTimeout(resolve, 250));

      // /no-discover/b is not discovered yet even though it's rendered
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/no-discover-start",
        "routes/_index",
        "routes/no-discover",
      ]);

      // /no-discover/b gets discovered on click
      await app.clickLink("/no-discover/b");
      await page.waitForSelector("#b");

      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/no-discover-start",
        "routes/_index",
        "routes/no-discover",
        "routes/no-discover.b",
      ]);
    });

    test("prefetches initially rendered forms", async ({ page }) => {
      let app = new PlaywrightFixture(appFixture, page);

      await app.goto("/form-initial", true);
      await page.waitForFunction(
        () =>
          (window as any).__reactRouterManifest.routes[
            "routes/form-initial-target"
          ],
      );
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/form-initial",
        "routes/_index",
        "routes/form-initial-target",
      ]);

      await app.clickSubmitButton("/form-initial-target");
      await page.waitForSelector("#a");
      expect(await app.getHtml("#a")).toBe(`<h1 id="a">A: A ACTION</h1>`);
    });

    test("prefetches forms rendered via navigations", async ({ page }) => {
      let app = new PlaywrightFixture(appFixture, page);

      await app.goto("/form-nav", true);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/form-nav", "routes/_index", "routes/form-nav.a"]);

      await app.clickLink("/form-nav/a");
      await page.waitForSelector("form");

      await page.waitForFunction(
        () => (window as any).__reactRouterManifest.routes["routes/form-nav.a.b"],
      );

      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/form-nav",
        "routes/_index",
        "routes/form-nav.a",
        "routes/form-nav.a.b",
      ]);
    });

    test("prefetches root index child when SSR-ing a deep route", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture, page);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/deep", true);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/deep", "routes/_index"]);

      // Without pre-loading the index, we'd "match" `/` to just the root route
      // client side and never fetch the `routes/_index` route
      await app.clickLink("/");
      await page.waitForSelector("#index");
      expect(await app.getHtml("#index")).toMatch(`Index`);

      expect(manifestRequests.length).toBe(0);
    });

    test("prefetches ancestor index children when SSR-ing a deep route", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture, page);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/parent/child/grandchild", true);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/parent",
        "routes/parent.child",
        "routes/parent.child.grandchild",
        "routes/_index",
        "routes/parent.child._index",
        "routes/parent._index",
      ]);

      // Without pre-loading the index, we'd "match" `/parent/child` to just the
      // parent and child routes client side and never fetch the
      // `routes/parent.child._index` route
      await app.clickLink("/parent/child");
      await page.waitForSelector("#child-index");
      expect(await app.getHtml("#parent")).toMatch("Parent");
      expect(await app.getHtml("#child")).toMatch("Child");
      expect(await app.getHtml("#child-index")).toMatch(`Child Index`);

      await app.clickLink("/parent");
      await page.waitForSelector("#parent-index");
      expect(await app.getHtml("#parent")).toMatch(`Parent`);
      expect(await app.getHtml("#parent-index")).toMatch(`Parent Index`);

      expect(manifestRequests.length).toBe(0);
    });

    test("prefetches ancestor pathless children when SSR-ing a deep route", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture, page);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/pathless/child", true);
      expect(await app.getHtml("#child")).toMatch("Child");
      expect(await page.$("#a")).toBeNull();
      expect(await page.$("#b")).toBeNull();

      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/pathless",
        "routes/pathless.child",
        "routes/_index",
        "routes/pathless._a",
        "routes/pathless._a._b",
        "routes/pathless._a._b._index",
      ]);
      expect(manifestRequests).toEqual([]);

      // Without pre-loading the index, we'd "match" `/pathless` to just the
      // parent route client side and never fetch the children pathless/index routes
      await app.clickLink("/pathless");
      await page.waitForSelector("#parent-index");
      expect(await page.$("#a")).not.toBeNull();
      expect(await page.$("#b")).not.toBeNull();
      expect(await app.getHtml("#parent")).toMatch("Parent");
      expect(await app.getHtml("#parent-index")).toMatch(
        "Parent Pathless Index",
      );
      expect(manifestRequests.length).toBe(0);

      // This will require a new fetch for the child2 portion
      await app.clickLink("/pathless/child2");
      await page.waitForSelector("#child2");
      expect(await app.getHtml("#parent")).toMatch(`Parent`);
      expect(await app.getHtml("#child2")).toMatch(`Child 2`);
      expect(manifestRequests).toEqual([
        expect.stringMatching(
          /\/__manifest\?paths=%2Fpathless%2C%2Fpathless%2Fchild2&version=/,
        ),
      ]);
    });

    test("skips prefetching if the URL gets too large", async ({ page }) => {
      let app = new PlaywrightFixture(appFixture, page);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/too-large", true);
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(manifestRequests.length).toBe(0);

      await app.clickLink("/too-large-a");
      await page.waitForSelector("#a");
      expect(await app.getHtml("#a")).toMatch("A LOADER");
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/too-large",
        "routes/_index",
        "routes/too-large-a",
      ]);
    });

    test("includes a version query parameter as a cachebuster", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture, page);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/cachebuster", true);
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(manifestRequests).toEqual([
        expect.stringMatching(
          /\/__manifest\?paths=%2Fcb-a%2C%2Fcb-b&version=[a-z0-9]{8}/,
        ),
      ]);
    });

    test("sorts url parameters", async ({ page }) => {
      let app = new PlaywrightFixture(appFixture, page);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/sort-params", true);
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(manifestRequests).toEqual([
        expect.stringMatching(
          /\/__manifest\?paths=%2Fsp-a%2C%2Fsp-b%2C%2Fsp-c%2C%2Fsp-d%2C%2Fsp-e%2C%2Fsp-f%2C%2Fsp-g/,
        ),
      ]);
    });

    test("handles interruptions from back to back navigations", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture, page);

      await app.goto("/interrupt", true);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/interrupt", "routes/_index"]);

      // /interrupt/b gets discovered on click
      await app.clickElement("[data-link]");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect(await (await page.$("body"))?.textContent()).not.toContain(
        "Not Found",
      );
      await page.waitForSelector("#b");

      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/interrupt",
        "routes/_index",
        "routes/interrupt.b",
      ]);
    });

    test("loads ancestor index routes on navigations", async ({ page }) => {
      let app = new PlaywrightFixture(appFixture, page);

      await app.goto("/anc-nav", true);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/anc-nav", "routes/_index"]);

      await app.clickLink("/anc-nav/a/b/c");
      await page.waitForSelector("#c");

      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/anc-nav",
        "routes/_index",
        "routes/anc-nav.a",
        "routes/anc-nav.a._index",
        "routes/anc-nav.a.b",
        "routes/anc-nav.a.b._index",
        "routes/anc-nav.a.b.c",
      ]);

      await app.clickLink("/anc-nav/a/b");
      await page.waitForSelector("#b-index");

      await app.clickLink("/anc-nav/a");
      await page.waitForSelector("#a-index");
    });

    test("manifest version mismatch reload should preserve query parameters and hash", async ({
      page,
    }) => {
      // Trigger mismatch + hard reload when trying to patch the /mismatch-other route
      await page.route(/\/__manifest/, async (route) => {
        if (
          route
            .request()
            .url()
            .includes(encodeURIComponent("/mismatch-other"))
        ) {
          await route.fulfill({
            status: 204,
            headers: {
              "X-Remix-Reload-Document": "true",
            },
          });
        } else {
          await route.continue();
        }
      });

      let app = new PlaywrightFixture(appFixture, page);

      await app.goto("/mismatch-reload");
      await page.waitForSelector("h1");
      await expect(page.locator("[data-location]")).toHaveText(
        "Location: /mismatch-reload",
      );

      // Click link to /mismatch-other with query params and hash
      // This should trigger manifest fetch -> version mismatch -> hard reload
      await app.clickLink(
        "/mismatch-other?token=abc123&ref=campaign#section1",
      );

      // Wait for the page to reload and render
      await page.waitForSelector("[data-location2]", { timeout: 5000 });

      // Query parameters and hash should be preserved after reload
      await expect(page.locator("[data-location2]")).toHaveText(
        "Location: /mismatch-other?token=abc123&ref=campaign#section1",
      );

      // Also verify the URL in the browser
      const currentUrl = page.url();
      expect(currentUrl).toContain("token=abc123");
      expect(currentUrl).toContain("ref=campaign");
      expect(currentUrl).toContain("#section1");
    });
  });

  test.describe("slug routes fixture", () => {
    let fixture: Fixture;
    let appFixture: AppFixture;

    test.beforeAll(async () => {
      fixture = await createFixture({
        files: {
          "app/root.tsx": js`
            import { Link, Outlet, Scripts } from "react-router";
            export function Layout({ children }) {
              return (
                <html lang="en">
                  <head></head>
                  <body>
                    <nav>
                      <Link to="/" discover="none">Go to /</Link>
                      <Link to="/a" discover="none">Go to /a</Link>
                      <Link to="/b" discover="none">Go to /b</Link>
                      <Link to="/something" discover="none">Go to /something</Link>
                      <Link to="/not/a/path" discover="none">Go to /not/a/path</Link>
                    </nav>
                    {children}
                    <Scripts />
                  </body>
                </html>
              );
            }
            export default function Root() {
              return <Outlet />;
            }
            export function ErrorBoundary() {
              return <h1 id="error">Error</h1>;
            }
          `,
          "app/routes/_index.tsx": js`
            export default function Index() {
              return <h1 id="index">Index</h1>;
            }
          `,
          "app/routes/slug-static-entry.tsx": js`
            import { Link } from "react-router";
            export default function Entry() {
              return (
                <>
                  <h1 id="index">Index</h1>
                  <Link to="/something">/something</Link>
                </>
              );
            }
          `,
          "app/routes/$slug.tsx": js`
            import { Link, useParams } from "react-router";
            export default function Component() {
              let params = useParams();
              return (
                <>
                  <h2 id="slug">Slug: {params.slug}</h2>
                  <Link to="/static" discover="none">Go to /static</Link>
                </>
              );
            }
          `,
          "app/routes/static.tsx": js`
            export default function Component() {
              return <h2 id="static">Static</h2>;
            }
          `,
        },
      });
      appFixture = await createAppFixture(fixture);
    });

    test.afterAll(() => {
      appFixture?.close();
    });

    test("detects higher-ranking static routes on the server when a slug match is already known by the client", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture, page);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/slug-static-entry", true);
      expect(await app.getHtml("#index")).toMatch("Index");
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/slug-static-entry",
        "routes/_index",
        "routes/$slug",
      ]);
      expect(manifestRequests).toEqual([
        expect.stringMatching(/\/__manifest\?paths=%2Fsomething&version=/),
      ]);
      manifestRequests = [];

      await app.clickLink("/something");
      await page.waitForSelector("#slug");
      expect(await app.getHtml("#slug")).toMatch("Slug");
      expect(manifestRequests).toEqual([]);

      // This will require a new fetch for the /static route
      await app.clickLink("/static");
      await page.waitForSelector("#static");
      expect(await app.getHtml("#static")).toMatch("Static");
      expect(manifestRequests).toEqual([
        expect.stringMatching(/\/__manifest\?paths=%2Fstatic&version=/),
      ]);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/slug-static-entry",
        "routes/_index",
        "routes/$slug",
        "routes/static",
      ]);
    });

    test("does not re-request for previously discovered slug routes", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture, page);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/", true);
      expect(await app.getHtml("#index")).toMatch("Index");
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/_index"]);
      expect(manifestRequests.length).toBe(0);

      // Click /a which will discover via a manifest request
      await app.clickLink("/a");
      await page.waitForSelector("#slug");
      expect(await app.getHtml("#slug")).toMatch("Slug: a");
      expect(manifestRequests).toEqual([
        expect.stringMatching(/\/__manifest\?paths=%2Fa&version=/),
      ]);
      manifestRequests = [];

      // Go back home
      await app.clickLink("/");
      await page.waitForSelector("#index");
      expect(manifestRequests).toEqual([]);

      // Click /a again which will not re-discover
      await app.clickLink("/a");
      await page.waitForSelector("#slug");
      expect(await app.getHtml("#slug")).toMatch("Slug: a");
      expect(manifestRequests).toEqual([]);
      manifestRequests = [];

      // Click /b which will need to discover
      await app.clickLink("/b");
      await page.waitForSelector("#slug");
      expect(await app.getHtml("#slug")).toMatch("Slug: b");
      expect(manifestRequests).toEqual([
        expect.stringMatching(/\/__manifest\?paths=%2Fb&version=/),
      ]);
    });

    test("does not re-request for previously navigated 404 routes", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture, page);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/", true);
      expect(await app.getHtml("#index")).toMatch("Index");
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/_index"]);
      expect(manifestRequests.length).toBe(0);

      // Click a 404 link which will try to discover via a manifest request
      await app.clickLink("/not/a/path");
      await page.waitForSelector("#error");
      expect(manifestRequests).toEqual([
        expect.stringMatching(
          /\/__manifest\?paths=%2Fnot%2C%2Fnot%2Fa%2C%2Fnot%2Fa%2Fpath&version=/,
        ),
      ]);
      manifestRequests = [];

      // Go to a valid slug route
      await app.clickLink("/something");
      await page.waitForSelector("#slug");
      expect(manifestRequests).toEqual([
        expect.stringMatching(/\/__manifest\?paths=%2Fsomething&version=/),
      ]);
      manifestRequests = [];

      // Click the same 404 link again which will not re-discover
      await app.clickLink("/not/a/path");
      await page.waitForSelector("#error");
      expect(manifestRequests).toEqual([]);
    });
  });

  test.describe("splat routes fixture", () => {
    let fixture: Fixture;
    let appFixture: AppFixture;

    test.beforeAll(async () => {
      fixture = await createFixture({
        files: {
          "app/root.tsx": js`
            import { Link, Outlet, Scripts } from "react-router";
            export default function Root() {
              return (
                <html lang="en">
                  <head></head>
                  <body>
                    <nav>
                      <Link to="/" discover="none">Go to /</Link>
                      <Link to="/a" discover="none">Go to /a</Link>
                      <Link to="/b/c" discover="none">Go to /b/c</Link>
                    </nav>
                    <Outlet />
                    <Scripts />
                  </body>
                </html>
              );
            }
          `,
          "app/routes/_index.tsx": js`
            export default function Index() {
              return <h1 id="index">Index</h1>;
            }
          `,
          "app/routes/splat-static-entry.tsx": js`
            import { Link } from "react-router";
            export default function Entry() {
              return (
                <>
                  <h1 id="index">Index</h1>
                  <Link to="/something">/something</Link>
                </>
              );
            }
          `,
          "app/routes/splat-comma-entry.tsx": js`
            import { Link } from "react-router";
            export default function Entry() {
              return (
                <>
                  <h1 id="index">Index</h1>
                  <Link to="/tags/a,b">/tags/a,b</Link>
                </>
              );
            }
          `,
          "app/routes/$.tsx": js`
            import { Link, useParams } from "react-router";
            export default function Component() {
              let params = useParams();
              return (
                <>
                  <h2 id="splat">Splat: {params["*"]}</h2>
                  <Link to="/static" discover="none">Go to /static</Link>
                </>
              );
            }
          `,
          "app/routes/static.tsx": js`
            export default function Component() {
              return <h2 id="static">Static</h2>;
            }
          `,
          "app/routes/tags.a,b.tsx": js`
            export default function Component() {
              return <h2 id="tags">Tags</h2>;
            }
          `,
        },
      });
      appFixture = await createAppFixture(fixture);
    });

    test.afterAll(() => {
      appFixture?.close();
    });

    test("detects higher-ranking static routes on the server when a splat match is already known by the client", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture, page);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/splat-static-entry", true);
      expect(await app.getHtml("#index")).toMatch("Index");
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/splat-static-entry",
        "routes/_index",
        "routes/$",
      ]);
      expect(manifestRequests).toEqual([
        expect.stringMatching(/\/__manifest\?paths=%2Fsomething&version=/),
      ]);
      manifestRequests = [];

      await app.clickLink("/something");
      await page.waitForSelector("#splat");
      expect(await app.getHtml("#splat")).toMatch("Splat");
      expect(manifestRequests).toEqual([]);

      // This will require a new fetch for the /static route
      await app.clickLink("/static");
      await page.waitForSelector("#static");
      expect(await app.getHtml("#static")).toMatch("Static");
      expect(manifestRequests).toEqual([
        expect.stringMatching(/\/__manifest\?paths=%2Fstatic&version=/),
      ]);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/splat-static-entry",
        "routes/_index",
        "routes/$",
        "routes/static",
      ]);
    });

    test("discovers routes for paths containing commas", async ({ page }) => {
      let app = new PlaywrightFixture(appFixture, page);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/splat-comma-entry", true);
      expect(await app.getHtml("#index")).toMatch("Index");
      await page.waitForFunction(
        () => (window as any).__reactRouterManifest.routes["routes/tags.a,b"],
      );
      expect(manifestRequests).toEqual([
        expect.stringMatching(
          /\/__manifest\?paths=%2Ftags%2C%2Ftags%2Fa%252Cb&version=/,
        ),
      ]);

      await app.clickLink("/tags/a,b");
      await page.waitForSelector("#tags");
      expect(await app.getHtml("#tags")).toMatch("Tags");
    });

    test("does not re-request for previously discovered splat routes", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture, page);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/", true);
      expect(await app.getHtml("#index")).toMatch("Index");
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/_index"]);
      expect(manifestRequests.length).toBe(0);

      // Click /a which will discover via a manifest request
      await app.clickLink("/a");
      await page.waitForSelector("#splat");
      expect(await app.getHtml("#splat")).toMatch("Splat: a");
      expect(manifestRequests).toEqual([
        expect.stringMatching(/\/__manifest\?paths=%2Fa&version=/),
      ]);
      manifestRequests = [];

      // Go back home
      await app.clickLink("/");
      await page.waitForSelector("#index");
      expect(manifestRequests).toEqual([]);

      // Click /a again which will not re-discover
      await app.clickLink("/a");
      await page.waitForSelector("#splat");
      expect(await app.getHtml("#splat")).toMatch("Splat: a");
      expect(manifestRequests).toEqual([]);
      manifestRequests = [];

      // Click /b/c which will need to discover
      await app.clickLink("/b/c");
      await page.waitForSelector("#splat");
      expect(await app.getHtml("#splat")).toMatch("Splat: b/c");
      expect(manifestRequests).toEqual([
        expect.stringMatching(/\/__manifest\?paths=%2Fb%2C%2Fb%2Fc&version=/),
      ]);
    });
  });

  test("allows configuration of the manifest path", async ({ page }) => {
    let fixture = await createFixture({
      files: {
        ...getFiles(),
        "react-router.config.ts": reactRouterConfig({
          routeDiscovery: { mode: "lazy", manifestPath: "/custom-manifest" },
        }),
      },
    });
    let appFixture = await createAppFixture(fixture);
    let app = new PlaywrightFixture(appFixture, page);
    try {
      let wrongManifestRequests: string[] = [];
      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          wrongManifestRequests.push(req.url());
        }
        if (req.url().includes("/custom-manifest")) {
          manifestRequests.push(req.url());
        }
      });

      await app.goto("/", true);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual(["root", "routes/_index", "routes/a"]);
      expect(manifestRequests).toEqual([
        expect.stringMatching(/\/custom-manifest\?paths=%2F%2C%2Fa&version=/),
      ]);
      manifestRequests = [];

      await app.clickLink("/a");
      await page.waitForSelector("#a");
      expect(await app.getHtml("#a")).toBe(`<h1 id="a">A: A LOADER</h1>`);
      // Wait for eager discovery to kick off
      await new Promise((r) => setTimeout(r, 500));
      expect(manifestRequests).toEqual([
        expect.stringMatching(
          /\/custom-manifest\?paths=%2Fa%2C%2Fa%2Fb&version=/,
        ),
      ]);

      expect(wrongManifestRequests).toEqual([]);
    } finally {
      await appFixture.close();
    }
  });

  test.describe("manifest version mismatch splat fixture", () => {
    let fixture: Fixture;
    let appFixture: AppFixture;

    test.beforeAll(async () => {
      fixture = await createFixture({
        files: {
          "app/root.tsx": js`
            import { Link, Outlet, Scripts, useFetcher, useNavigation, useRouteError } from "react-router";

            export function Layout({ children }) {
              let navigation = useNavigation();
              return (
                <html lang="en">
                  <body>
                    <p data-navigation-state>{navigation.state}</p>
                    {children}
                    <Scripts />
                  </body>
                </html>
              );
            }

            export default function Root() {
              let fetcher = useFetcher();
              return (
                <>
                  <Link to="/other" discover="none">Navigate</Link>
                  <button onClick={() => fetcher.load("/other")}>Fetch</button>
                  <Outlet />
                </>
              );
            }

            export function ErrorBoundary() {
              let error = useRouteError();
              return <p data-error>{error.message}</p>;
            }
          `,
          "app/routes/$.tsx": js`
            export function loader() { return "SPLAT"; }
            export default function Splat() { return <h1>Splat</h1>; }
          `,
          "app/routes/other.tsx": js`
            export function loader() { return "OTHER"; }
            export default function Other() { return <h1>Other</h1>; }
          `,
        },
      });
      appFixture = await createAppFixture(fixture);
    });

    test.afterAll(() => {
      appFixture?.close();
    });

    for (let operation of ["navigation", "fetcher"] as const) {
      test(`manifest version mismatch fails ${operation} instead of loading a stale splat after a previous reload`, async ({
        page,
      }) => {
        let app = new PlaywrightFixture(appFixture, page);
        let documents: string[] = [];
        let dataRequests: string[] = [];
        page.on("request", (request) => {
          if (request.resourceType() === "document") {
            documents.push(request.url());
          }
          if (new URL(request.url()).pathname.endsWith(".data")) {
            dataRequests.push(request.url());
          }
        });
        await page.route(/\/__manifest\?/, (route) =>
          route.fulfill({
            status: 204,
            headers: { "X-Remix-Reload-Document": "true" },
          }),
        );

        // Start on the splat so it is present in the partial client manifest.
        await app.goto("/unknown");
        await expect(
          page.getByRole("heading", { name: "Splat" }),
        ).toBeVisible();
        await page.evaluate(() => {
          sessionStorage.setItem(
            "react-router-manifest-version",
            (window as any).__reactRouterManifest.version,
          );
        });
        if (operation === "navigation") {
          await page.getByRole("link", { name: "Navigate" }).click();
        } else {
          await page.getByRole("button", { name: "Fetch" }).click();
        }

        await expect(page.locator("[data-error]")).toHaveText(
          "Unable to discover routes due to manifest version mismatch.",
        );
        await expect(page.locator("[data-navigation-state]")).toHaveText(
          "idle",
        );
        expect(documents).toHaveLength(1);
        expect(dataRequests).toEqual([]);
      });
    }
  });

  test("Preserves meta tags on hash links in splat routes", async ({
    page,
  }) => {
    let fixture = await createFixture({
      files: {
        "app/routes.ts": js`
          import { type RouteConfig, index, route } from "@react-router/dev/routes";
          export default [
            index("routes/_index.tsx"),
            route("*", "routes/catchall.tsx"),
          ] satisfies RouteConfig;
        `,
        "app/root.tsx": js`
          import { Links, Meta, Outlet, Scripts } from "react-router";
          export default function Root() {
            return (
              <html lang="en">
                <head>
                  <Meta />
                  <Links />
                </head>
                <body>
                  <Outlet />
                  <Scripts />
                </body>
              </html>
            );
          }
        `,
        "app/routes/_index.tsx": js`
          import { Link } from "react-router";
          export function meta() {
            return [{ title: "Home" }];
          }
          export default function Index() {
            return (
              <div>
                <h1>Home</h1>
                <Link to="/catchall" data-testid="go-catchall">
                  Go to catchall
                </Link>
              </div>
            );
          }
        `,
        "app/routes/catchall.tsx": js`
          import { Link } from "react-router";
          export function meta() {
            return [{ title: "Catchall" }];
          }
          export default function Catchall() {
            return (
              <div>
                <h1 data-testid="catchall-heading">Catchall route</h1>
                <Link to="#hash" data-testid="hash-link">Hash link</Link>
              </div>
            );
          }
        `,
      },
    });

    let appFixture = await createAppFixture(fixture);
    let app = new PlaywrightFixture(appFixture, page);

    // / => /catch-all => /catch-all#hash
    await app.goto("/");
    expect(await page.title()).toBe("Home");
    await page.waitForSelector("[data-testid='go-catchall']");
    await page.click("[data-testid='go-catchall']");
    await page.waitForSelector("[data-testid='catchall-heading']");
    expect(await page.title()).toBe("Catchall");

    await page.click("[data-testid='hash-link']");
    // Hash navigation doesn't trigger a load event; waitForFunction polls the DOM directly
    await page.waitForFunction(() => window.location.hash === "#hash");
    expect(await page.title()).toBe("Catchall");

    // /catch-all => /catch-all#hash
    await app.goto("/catchall");
    await page.waitForSelector("[data-testid='catchall-heading']");
    expect(await page.title()).toBe("Catchall");

    await page.click("[data-testid='hash-link']");
    // Hash navigation doesn't trigger a load event; waitForFunction polls the DOM directly
    await page.waitForFunction(() => window.location.hash === "#hash");
    expect(await page.title()).toBe("Catchall");

    appFixture.close();
  });

  test.describe("routeDiscovery=initial", () => {
    test("loads full manifest on initial load", async ({ page }) => {
      let fixture = await createFixture({
        files: {
          ...getFiles(),
          "react-router.config.ts": reactRouterConfig({
            routeDiscovery: { mode: "initial" },
          }),
          "app/entry.client.tsx": js`
            import { HydratedRouter } from "react-router/dom";
            import { startTransition, StrictMode } from "react";
            import { hydrateRoot } from "react-dom/client";
            startTransition(() => {
              hydrateRoot(
                document,
                <StrictMode>
                  <HydratedRouter discover={"none"} />
                </StrictMode>
              );
            });
          `,
        },
      });
      let appFixture = await createAppFixture(fixture);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      let app = new PlaywrightFixture(appFixture, page);
      let res = await fixture.requestDocument("/");
      let html = await res.text();

      expect(html).not.toContain("window.__reactRouterManifest = {");
      expect(html).toContain(
        '<link rel="modulepreload" href="/assets/manifest-',
      );

      // Linking to A succeeds
      await app.goto("/", true);
      expect(
        await page.evaluate(() =>
          Object.keys((window as any).__reactRouterManifest.routes),
        ),
      ).toEqual([
        "root",
        "routes/_index",
        "routes/a",
        "routes/a.b",
        "routes/a.b.c",
      ]);

      await app.clickLink("/a");
      await page.waitForSelector("#a");
      expect(await app.getHtml("#a")).toBe(`<h1 id="a">A: A LOADER</h1>`);
      expect(manifestRequests).toEqual([]);
      appFixture.close();
    });

    test("defaults to `routeDiscovery=initial` when `ssr:false` is set", async ({
      page,
    }) => {
      let fixture = await createFixture({
        spaMode: true,
        files: {
          "react-router.config.ts": reactRouterConfig({
            ssr: false,
          }),
          "app/root.tsx": js`
            import * as React from "react";
            import { Link, Links, Meta, Outlet, Scripts } from "react-router";
            export default function Root() {
              let [showLink, setShowLink] = React.useState(false);
              return (
                <html lang="en">
                  <head>
                    <Meta />
                    <Links />
                  </head>
                  <body>
                    <Link to="/">Home</Link><br/>
                    <Link to="/a">/a</Link><br/>
                    <Outlet />
                    <Scripts />
                  </body>
                </html>
              );
            }
          `,
          "app/routes/_index.tsx": js`
            export default function Index() {
              return <h1 id="index">Index</h1>
            }
          `,

          "app/routes/a.tsx": js`
            export function clientLoader({ request }) {
              return { message: "A LOADER" };
            }
            export default function Index({ loaderData }) {
              return <h1 id="a">A: {loaderData.message}</h1>
            }
          `,
        },
      });
      let appFixture = await createAppFixture(fixture);

      let manifestRequests: string[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/__manifest")) {
          manifestRequests.push(req.url());
        }
      });

      let app = new PlaywrightFixture(appFixture, page);
      let res = await fixture.requestDocument("/");
      let html = await res.text();

      expect(html).toContain('"routeDiscovery":{"mode":"initial"}');

      await app.goto("/", true);
      await page.waitForSelector("#index");
      await app.clickLink("/a");
      await page.waitForSelector("#a");
      expect(await app.getHtml("#a")).toBe(`<h1 id="a">A: A LOADER</h1>`);
      expect(manifestRequests).toEqual([]);
      appFixture.close();
    });

    test("Errors if you try to set routeDiscovery=lazy and ssr:false", async () => {
      let ogConsole = console.error;
      console.error = () => {};
      let buildStdio = new PassThrough();
      let err;
      try {
        await createFixture({
          buildStdio,
          spaMode: true,
          files: {
            ...getFiles(),
            "react-router.config.ts": reactRouterConfig({
              ssr: false,
              routeDiscovery: { mode: "lazy" },
            }),
          },
        });
      } catch (e) {
        err = e;
      }

      let chunks: Buffer[] = [];
      let buildOutput = await new Promise<string>((resolve, reject) => {
        buildStdio.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        buildStdio.on("error", (err) => reject(err));
        buildStdio.on("end", () =>
          resolve(Buffer.concat(chunks).toString("utf8")),
        );
      });

      expect(err).toEqual(new Error("Build failed, check the output above"));
      expect(buildOutput).toContain(
        'Error: The `routeDiscovery.mode` config cannot be set to "lazy" when setting `ssr:false`',
      );
      console.error = ogConsole;
    });
  });
}
