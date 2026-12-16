import { test, expect } from "@playwright/test";

import { UNSAFE_ServerMode as ServerMode } from "react-router";
import {
  createAppFixture,
  createFixture,
  js,
} from "./helpers/create-fixture.js";
import type { Fixture, AppFixture } from "./helpers/create-fixture.js";
import { PlaywrightFixture } from "./helpers/playwright-fixture.js";

test.describe("root route", () => {
  let fixture: Fixture;
  let appFixture: AppFixture;

  test.afterAll(() => {
    appFixture.close();
  });

  test("matches the sole root route on /", async ({ page }) => {
    fixture = await createFixture({
      files: {
        "app/root.tsx": js`
          export default function Root() {
            return (
              <html>
                <body>
                  <h1>Hello Root!</h1>
                </body>
              </html>
            );
          }
        `,
      },
    });
    appFixture = await createAppFixture(fixture);
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/");
    await page.waitForSelector("h1");
    expect(await app.getHtml("h1")).toMatch("Hello Root!");
  });

  test("renders the Layout around the component", async ({ page }) => {
    fixture = await createFixture({
      files: {
        "app/root.tsx": js`
          export function Layout({ children }) {
            return (
              <html>
                <head>
                  <title>Layout Title</title>
                </head>
                <body>
                  {children}
                </body>
              </html>
            );
          }
          export default function Root() {
            return <h1>Hello Root!</h1>;
          }
        `,
      },
    });
    appFixture = await createAppFixture(fixture);
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/");
    await page.waitForSelector("h1");
    expect(await app.getHtml("title")).toMatch("Layout Title");
    expect(await app.getHtml("h1")).toMatch("Hello Root!");
  });

  test("renders the Layout around the ErrorBoundary", async ({ page }) => {
    let oldConsoleError;
    oldConsoleError = console.error;
    console.error = () => {};

    fixture = await createFixture(
      {
        files: {
          "app/root.tsx": js`
          import { useRouteError } from "react-router";
          export function Layout({ children }) {
            return (
              <html>
                <head>
                  <title>Layout Title</title>
                </head>
                <body>
                  {children}
                </body>
              </html>
            );
          }
          export default function Root() {
            throw new Error('broken render')
          }
          export function ErrorBoundary() {
            return <p>{useRouteError().message}</p>;
          }
        `,
        },
      },
      ServerMode.Development,
    );
    appFixture = await createAppFixture(fixture, ServerMode.Development);
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/");
    await page.waitForSelector("p");
    expect(await app.getHtml("title")).toMatch("Layout Title");
    expect(await app.getHtml("p")).toMatch("broken render");

    console.error = oldConsoleError;
  });

  test("renders the Layout around the default ErrorBoundary", async ({
    page,
  }) => {
    let oldConsoleError;
    oldConsoleError = console.error;
    console.error = () => {};

    fixture = await createFixture(
      {
        files: {
          "app/root.tsx": js`
          export function Layout({ children }) {
            return (
              <html>
                <head>
                  <title>Layout Title</title>
                </head>
                <body>
                  {children}
                </body>
              </html>
            );
          }
          export default function Root() {
            throw new Error('broken render')
          }
        `,
        },
      },
      ServerMode.Development,
    );
    appFixture = await createAppFixture(fixture, ServerMode.Development);
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/");
    await page.waitForSelector("h1");
    expect(await app.getHtml("title")).toMatch("Layout Title");
    expect(await app.getHtml("h1")).toMatch("Application Error");

    console.error = oldConsoleError;
  });

  test("Skip the Layout on subsequent server renders if Layout/ErrorBoundary throws (sync)", async ({
    page,
  }) => {
    let oldConsoleError;
    oldConsoleError = console.error;
    console.error = () => {};

    fixture = await createFixture(
      {
        files: {
          "app/root.tsx": js`
            import * as React from "react";
            import { Scripts, useRouteError, useRouteLoaderData } from "react-router";
            export function Layout({ children }) {
              let data = useRouteLoaderData("root");
              return (
                <html>
                  <head>
                    <title>Layout Title</title>
                  </head>
                  <body id="layout">
                    <p>{data.this.should.throw}</p>
                    {children}
                    <Scripts />
                  </body>
                </html>
              );
            }
            export function loader() {
              return { ok: true };
            }
            export default function Root() {
              return <p>success</p>;
            }
            export function ErrorBoundary() {
              return <p>error</p>;
            }
          `,
        },
      },
      ServerMode.Development,
    );
    appFixture = await createAppFixture(fixture, ServerMode.Development);
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/");
    // The server should send back the fallback 500 HTML since it was unable
    // to render the Layout/ErrorBoundary combo
    expect(await app.page.$("#layout")).toBeNull();
    expect(await app.getHtml("pre")).toMatch("Unexpected Server Error");
    expect(await app.getHtml("pre")).toMatch(
      "Cannot read properties of undefined",
    );

    console.error = oldConsoleError;
  });

  test("Skip the Layout on subsequent client renders if Layout/ErrorBoundary throws (async)", async ({
    page,
    browserName,
  }) => {
    let oldConsoleError;
    oldConsoleError = console.error;
    console.error = () => {};

    fixture = await createFixture(
      {
        files: {
          "app/root.tsx": js`
            import * as React from "react";
            import { Await, Scripts, useRouteError, useRouteLoaderData } from "react-router";
            export function Layout({ children }) {
              let data = useRouteLoaderData("root");
              return (
                <html>
                  <head>
                    <title>Layout Title</title>
                  </head>
                  <body id="layout">
                    <React.Suspense fallback={<p id="loading">Loading...</p>}>
                      <Await resolve={data.lazy}>
                        {(v) => <p>{v.this.should.throw}</p>}
                      </Await>
                    </React.Suspense>
                    {children}
                    <Scripts />
                  </body>
                </html>
              );
            }
            export function loader() {
              return {
                // this lets the app hydrate properly, then reject the promise,
                // which should throw on the initial render _and_ the error render,
                // resulting in us bubbling to the default error boundary and skipping
                // our Layout component entirely to avoid a loop
                lazy: new Promise((r) => setTimeout(() => r(null), 1000)),
              };
            }
            export default function Root() {
              return <p>success</p>;
            }
            export function ErrorBoundary() {
              return <p>error</p>;
            }
          `,
        },
      },
      ServerMode.Development,
    );
    appFixture = await createAppFixture(fixture, ServerMode.Development);
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/", false);
    expect(await app.page.$("#layout")).toBeDefined();
    expect(await app.getHtml("#loading")).toMatch("Loading...");
    await page.waitForSelector("h1");
    expect(await app.page.$("#layout")).toBeNull();
    expect(await app.getHtml("title")).toMatch("Application Error");
    expect(await app.getHtml("h1")).toMatch("Application Error");
    if (browserName === "chromium") {
      expect(await app.getHtml("pre")).toMatch(
        "TypeError: Cannot read properties of null",
      );
    } else {
      // Other browsers don't include the error message in the stack trace so just
      // ensure we get the `<pre>` rendered
      expect(await app.getHtml("pre")).toMatch("color: red;");
    }

    console.error = oldConsoleError;
  });

  test("Skip the Layout on subsequent server renders if the Layout/DefaultErrorBoundary throws (sync)", async ({
    page,
  }) => {
    let oldConsoleError;
    oldConsoleError = console.error;
    console.error = () => {};

    fixture = await createFixture(
      {
        files: {
          "app/root.tsx": js`
            import * as React from "react";
            import { Scripts, useRouteLoaderData } from "react-router";
            export function Layout({ children }) {
              let data = useRouteLoaderData("root");
              return (
                <html>
                  <head>
                    <title>Layout Title</title>
                  </head>
                  <body id="layout">
                    <p>{data.this.should.throw}</p>
                    {children}
                    <Scripts />
                  </body>
                </html>
              );
            }
            export function loader() {
              return { ok: true };
            }
            export default function Root() {
              return <p>success</p>;
            }
          `,
        },
      },
      ServerMode.Development,
    );
    appFixture = await createAppFixture(fixture, ServerMode.Development);
    let app = new PlaywrightFixture(appFixture, page);

    await app.goto("/");
    // The server should send back the fallback 500 HTML since it was unable
    // to render the Layout/ErrorBoundary combo
    expect(await app.page.$("#layout")).toBeNull();
    expect(await app.getHtml("pre")).toMatch("Unexpected Server Error");
    expect(await app.getHtml("pre")).toMatch(
      "Cannot read properties of undefined",
    );

    console.error = oldConsoleError;
  });

  test("Skip the Layout on subsequent client renders if the Layout/DefaultErrorBoundary throws (async)", async ({
    page,
    browserName,
  }) => {
    let oldConsoleError;
    oldConsoleError = console.error;
    console.error = () => {};

    fixture = await createFixture(
      {
        files: {
          "app/root.tsx": js`
            import * as React from "react";
            import { Await, Scripts, useRouteError, useRouteLoaderData } from "react-router";
            export function Layout({ children }) {
              let data = useRouteLoaderData("root");
              return (
                <html>
                  <head>
                    <title>Layout Title</title>
                  </head>
                  <body id="layout">
                    <React.Suspense fallback={<p id="loading">Loading...</p>}>
                      <Await resolve={data.lazy}>
                        {(v) => <p>{v.this.should.throw}</p>}
                      </Await>
                    </React.Suspense>
                    {children}
                    <Scripts />
                  </body>
                </html>
              );
            }
            export function loader() {
              return {
                // this lets the app hydrate properly, then reject the promise,
                // which should throw on the initial render _and_ the error render,
                // resulting in us bubbling to the default error boundary and skipping
                // our Layout component entirely to avoid a loop
                lazy: new Promise((r) => setTimeout(() => r(null), 1000)),
              };
            }
            export default function Root() {
              return <p>success</p>;
            }
          `,
        },
      },
      ServerMode.Development,
    );
    appFixture = await createAppFixture(fixture, ServerMode.Development);
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/", false);
    expect(await app.page.$("#layout")).toBeDefined();
    expect(await app.getHtml("#loading")).toMatch("Loading...");
    await page.waitForSelector("h1");
    expect(await app.page.$("#layout")).toBeNull();
    expect(await app.getHtml("title")).toMatch("Application Error");
    expect(await app.getHtml("h1")).toMatch("Application Error");

    if (browserName === "chromium") {
      expect(await app.getHtml("pre")).toMatch(
        "TypeError: Cannot read properties of null",
      );
    } else {
      // Other browsers don't include the error message in the stack trace so just
      // ensure we get the `<pre>` rendered
      expect(await app.getHtml("pre")).toMatch("color: red;");
    }

    console.error = oldConsoleError;
  });
});

test.describe("root route Layout error boundary stability", () => {
  for (const templateName of [
    "vite-7-template",
    "rsc-vite-framework",
  ] as const) {
    test(`keeps root Layout mounted across data errors and recovery (${templateName})`, async ({
      page,
    }) => {
      let localFixture = await createFixture({
        templateName,
        files: {
          "app/root.tsx": js`
            import * as React from "react";
            import { Link, Links, Meta, Outlet, ${templateName === "rsc-vite-framework" ? "" : "Scripts,"} useRouteError } from "react-router";

            export function Layout({ children }) {
              let [count, setCount] = React.useState(0);
              React.useEffect(() => {
                window.__layoutMounts = (window.__layoutMounts || 0) + 1;
              }, []);

              return (
                <html>
                  <head>
                    <Meta />
                    <Links />
                  </head>
                  <body>
                    <nav>
                      <Link to="/">Home</Link>
                      <Link to="/bad">Bad</Link>
                      <Link to="/unknown">Unknown</Link>
                    </nav>
                    <button id="inc" onClick={() => setCount((c) => c + 1)}>
                      Count: {count}
                    </button>
                    {children}
                    ${templateName === "rsc-vite-framework" ? "" : "<Scripts />"}
                  </body>
                </html>
              );
            }

            export default function App() {
              return <Outlet />;
            }

            export function ErrorBoundary() {
              let error = useRouteError();
              return (
                <div id="error-boundary">
                  Boundary: {error?.status || error?.message || String(error)}
                </div>
              );
            }
          `,
          "app/routes/_index.tsx": js`
            export default function Home() {
              return <h1 id="page">Home Page</h1>;
            }
          `,
          "app/routes/bad.tsx": js`
            export function loader() {
              throw new Error("Loader exploded");
            }
            export default function Bad() {
              return <h1 id="page">Bad Page</h1>;
            }
          `,
        },
      });
      let localAppFixture = await createAppFixture(localFixture);
      try {
        let app = new PlaywrightFixture(localAppFixture, page);
        await app.goto("/", true);
        await page.waitForSelector("#page");
        expect(await page.evaluate(() => (window as any).__layoutMounts)).toBe(
          1,
        );

        await page.click("#inc");
        await expect(page.locator("#inc")).toHaveText("Count: 1");

        await app.clickLink("/bad");
        await page.waitForSelector("#error-boundary");
        expect(await page.evaluate(() => (window as any).__layoutMounts)).toBe(
          1,
        );
        await expect(page.locator("#inc")).toHaveText("Count: 1");

        await app.clickLink("/unknown");
        await expect(page.locator("#error-boundary")).toContainText("404");
        expect(await page.evaluate(() => (window as any).__layoutMounts)).toBe(
          1,
        );
        await expect(page.locator("#inc")).toHaveText("Count: 1");

        await app.clickLink("/");
        await page.waitForSelector("#page");
        expect(await page.evaluate(() => (window as any).__layoutMounts)).toBe(
          1,
        );
        await expect(page.locator("#inc")).toHaveText("Count: 1");

        // Direct SSR load of an errored document, hydrate, then recover
        await app.goto("/bad", true);
        await page.waitForSelector("#error-boundary");
        expect(await page.evaluate(() => (window as any).__layoutMounts)).toBe(
          1,
        );
        await page.click("#inc");
        await expect(page.locator("#inc")).toHaveText("Count: 1");

        await app.clickLink("/");
        await page.waitForSelector("#page");
        expect(await page.evaluate(() => (window as any).__layoutMounts)).toBe(
          1,
        );
        await expect(page.locator("#inc")).toHaveText("Count: 1");
      } finally {
        localAppFixture.close();
      }
    });
  }

  test("bubbles to root ErrorBoundary during SSR when a child ErrorBoundary throws while rendering a data error", async () => {
    let localFixture = await createFixture({
      files: {
        "app/root.tsx": js`
          import { Links, Meta, Outlet, Scripts, useRouteError } from "react-router";

          export function Layout({ children }) {
            return (
              <html>
                <head>
                  <Meta />
                  <Links />
                </head>
                <body>
                  {children}
                  <Scripts />
                </body>
              </html>
            );
          }

          export default function App() {
            return <Outlet />;
          }

          export function ErrorBoundary() {
            let error = useRouteError();
            return <div id="root-boundary">Root caught: {error?.message}</div>;
          }
        `,
        "app/routes/child.tsx": js`
          export function loader() {
            throw new Error("Child loader boom");
          }
          export default function Child() {
            return <div>Child</div>;
          }
          export function ErrorBoundary() {
            throw new Error("Child boundary boom");
          }
        `,
      },
    });
    let localAppFixture = await createAppFixture(localFixture);
    try {
      let res = await localFixture.requestDocument("/child");
      expect(res.status).toBe(500);
      let html = await res.text();
      expect(html).toContain('id="root-boundary"');
      expect(html).toContain("Root caught:");
    } finally {
      localAppFixture.close();
    }
  });
});
