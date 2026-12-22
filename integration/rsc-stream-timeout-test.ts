import { test, expect } from "@playwright/test";

import { PlaywrightFixture } from "./helpers/playwright-fixture.js";
import {
  createAppFixture,
  createFixture,
  js,
} from "./helpers/create-fixture.js";
import type { AppFixture, Fixture } from "./helpers/create-fixture.js";

test.describe("RSC Framework: streamTimeout", () => {
  let fixture: Fixture;
  let appFixture: AppFixture;

  test.beforeAll(async () => {
    fixture = await createFixture({
      templateName: "rsc-vite-framework",
      files: {
        "app/entry.rsc.tsx": js`
          import { unstable_reactRouterServeConfig } from "@react-router/dev/config/default-rsc-entries/entry.rsc";
          import {
            createTemporaryReferenceSet,
            decodeAction,
            decodeFormState,
            decodeReply,
            loadServerAction,
            renderToReadableStream,
          } from "@vitejs/plugin-rsc/rsc";
          import { unstable_matchRSCServerRequest as matchRSCServerRequest } from "react-router";
          import routes from "virtual:react-router/unstable_rsc/routes";

          export { unstable_reactRouterServeConfig };

          function fetchServer(request: Request) {
            return matchRSCServerRequest({
              createTemporaryReferenceSet,
              decodeAction,
              decodeFormState,
              decodeReply,
              loadServerAction,
              request,
              routes,
              streamTimeout: 500,
              onError(error) {
                // The fixture's request helpers run this handler in the test
                // process, so the test can read what was reported
                (globalThis.__streamTimeoutErrors ??= []).push(error);
              },
              generateResponse(match, options) {
                return new Response(
                  renderToReadableStream(match.payload, options),
                  { status: match.statusCode, headers: match.headers },
                );
              },
            });
          }

          export default {
            async fetch(request: Request) {
              const ssr = await import.meta.viteRsc.loadModule<
                typeof import("./entry.ssr")
              >("ssr", "index");
              return ssr.generateHTML(request, await fetchServer(request));
            },
          };
        `,
        "app/routes/_index.tsx": js`
          import { Link } from "react-router";

          export default function Index() {
            return (
              <>
                <Link to="/timeout">Timeout</Link>
                <Link to="/async-server-component">Async Server Component</Link>
                <Link to="/server-await">Server Await</Link>
              </>
            );
          }
        `,
        "app/routes/server-await.tsx": js`
          import { Suspense } from "react";
          import { Await } from "react-router";

          export function loader() {
            return { never: new Promise(() => {}) };
          }

          export function ServerComponent({ loaderData }) {
            return (
              <Suspense fallback={<p id="server-await-fallback">loading</p>}>
                <Await
                  resolve={loaderData.never}
                  errorElement={<p id="server-await-error">TIMED_OUT</p>}
                >
                  {() => <p>RESOLVED</p>}
                </Await>
              </Suspense>
            );
          }

          export function ErrorBoundary() {
            return <p id="server-await-boundary">SERVER_AWAIT_TIMED_OUT</p>;
          }
        `,
        "app/routes/async-server-component.tsx": js`
          export async function ServerComponent() {
            await new Promise(() => {});
            return <p id="async-sc">RESOLVED</p>;
          }

          export function ErrorBoundary() {
            return <p id="async-sc-error">ASYNC_SC_TIMED_OUT</p>;
          }
        `,
        "app/routes/timeout.tsx": js`
          import { Suspense } from "react";
          import { Await } from "react-router";

          export function loader() {
            return {
              fast: Promise.resolve("FAST_VALUE"),
              never: new Promise(() => {}),
            };
          }

          export default function Timeout({ loaderData }) {
            return (
              <>
                <h1>TIMEOUT_ROUTE</h1>
                <Suspense fallback={<p id="fast-fallback">loading</p>}>
                  <Await resolve={loaderData.fast}>
                    {(value) => <p id="fast">{value}</p>}
                  </Await>
                </Suspense>
                <Suspense fallback={<p id="never-fallback">loading</p>}>
                  <Await
                    resolve={loaderData.never}
                    errorElement={<p id="never-error">TIMED_OUT</p>}
                  >
                    {() => <p id="never">RESOLVED</p>}
                  </Await>
                </Suspense>
              </>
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

  test("renders the errorElement for pending promises after the timeout in the document", async () => {
    let errors: unknown[] = [];
    (globalThis as any).__streamTimeoutErrors = errors;

    let response = await fixture.requestDocument("/timeout");
    let html = await response.text();

    expect(html).toContain("<h1>TIMEOUT_ROUTE</h1>");
    expect(html).toContain('<p id="fast">FAST_VALUE</p>');
    expect(html).toContain('<p id="never-error">TIMED_OUT</p>');
    // Like Framework Mode, the timeout isn't reported as an error in the app
    expect(errors).toEqual([]);
  });

  test("renders the errorElement for pending promises after the timeout on client navigations", async ({
    page,
  }) => {
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/");
    await app.clickLink("/timeout");
    await expect(page.locator("h1")).toHaveText("TIMEOUT_ROUTE");
    await expect(page.locator("#fast")).toHaveText("FAST_VALUE");
    await expect(page.locator("#never-error")).toHaveText("TIMED_OUT");
  });

  test("aborts pending async Server Components after the timeout", async () => {
    let errors: unknown[] = [];
    (globalThis as any).__streamTimeoutErrors = errors;

    let response = await fixture.requestDocument("/async-server-component");
    let html = await response.text();

    expect(html).toContain('<p id="async-sc-error">ASYNC_SC_TIMED_OUT</p>');
    expect(errors).toEqual([]);
  });

  test("renders the ErrorBoundary for a pending <Await> in a Server Component after the timeout", async ({
    page,
  }) => {
    let app = new PlaywrightFixture(appFixture, page);
    await app.goto("/");
    await app.clickLink("/server-await");
    // Flight aborts the <Await> render itself, so it can't render errorElement
    await expect(page.locator("#server-await-boundary")).toHaveText(
      "SERVER_AWAIT_TIMED_OUT",
    );
    await expect(page.locator("#server-await-error")).toHaveCount(0);

    // Documents show the same UI once hydrated
    await app.goto("/server-await");
    await expect(page.locator("#server-await-boundary")).toHaveText(
      "SERVER_AWAIT_TIMED_OUT",
    );
    await expect(page.locator("#server-await-error")).toHaveCount(0);
  });
});
