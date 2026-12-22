import { globSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import getPort from "get-port";
import { test, expect } from "@playwright/test";

import { PlaywrightFixture } from "./helpers/playwright-fixture.js";
import {
  createAppFixture,
  createFixture,
  js,
} from "./helpers/create-fixture.js";
import type { AppFixture, Fixture } from "./helpers/create-fixture.js";
import {
  build,
  createProject,
  dev,
  reactRouterConfig,
  viteConfig,
} from "./helpers/vite.js";

test.describe("RSC Framework unstable_serverFunctions", () => {
  test.describe("unstable_serverFunctions: false (runtime behavior)", () => {
    let fixture: Fixture;
    let appFixture: AppFixture | undefined;

    test.beforeAll(async () => {
      fixture = await createFixture({
        templateName: "rsc-vite-framework",
        files: {
          "react-router.config.ts": js`
            export default {
              unstable_serverFunctions: false,
            };
          `,
          "app/state.ts": js`
            export const state = {
              count: 0,
              fetcherCount: 0,
              submitCount: 0,
              middlewarePosts: 0,
              actionPayload: "",
            };
          `,
          "app/client-controls.tsx": js`
            "use client";
            import { useActionState, useState } from "react";
            import { Form, useFetcher, useSubmit } from "react-router";

            export function ClientControls({
              count,
              fetcherCount,
              submitCount,
              actionPayload,
            }: {
              count: number;
              fetcherCount: number;
              submitCount: number;
              actionPayload: string;
            }) {
              const fetcher = useFetcher();
              const submit = useSubmit();
              const [clientFormValue, setClientFormValue] = useState("");
              const [clientState, clientStateAction] = useActionState(
                async (prev: number, formData: FormData) =>
                  prev + Number(formData.get("delta") ?? 1),
                0,
              );

              return (
                <div>
                  <p data-loader-count>{count}</p>
                  <p data-fetcher-count>{fetcherCount}</p>
                  <p data-submit-count>{submitCount}</p>
                  <p data-action-payload>{actionPayload}</p>

                  <Form method="post">
                    <input type="hidden" name="intent" value="form" />
                    <button type="submit" data-route-form-btn>
                      Submit Route Form
                    </button>
                  </Form>

                  <fetcher.Form method="post">
                    <input type="hidden" name="intent" value="fetcher" />
                    <button type="submit" data-fetcher-btn>
                      Submit Fetcher
                    </button>
                  </fetcher.Form>

                  <button
                    type="button"
                    data-submit-btn
                    onClick={() => submit({ intent: "submit" }, { method: "post" })}
                  >
                    Use Submit
                  </button>

                  <form
                    action={(formData) => {
                      setClientFormValue(String(formData.get("msg") ?? ""));
                    }}
                  >
                    <input type="hidden" name="msg" value="from-client-form" />
                    <button type="submit" data-client-form-btn>
                      Client Form Action
                    </button>
                  </form>
                  <p data-client-form-value>{clientFormValue}</p>

                  <form action={clientStateAction}>
                    <input type="hidden" name="delta" value="2" />
                    <button type="submit" data-client-action-state-btn>
                      Client useActionState
                    </button>
                  </form>
                  <p data-client-action-state>{clientState}</p>
                </div>
              );
            }
          `,
          "app/routes/_index.tsx": js`
            import { Suspense } from "react";
            import { Await } from "react-router";
            import { state } from "../state";
            import { ClientControls } from "../client-controls";

            export const middleware = [
              async ({ request }, next) => {
                if (request.method === "POST") {
                  state.middlewarePosts++;
                }
                return next();
              },
            ];

            export function loader() {
              return {
                count: state.count,
                fetcherCount: state.fetcherCount,
                submitCount: state.submitCount,
                middlewarePosts: state.middlewarePosts,
                actionPayload: state.actionPayload,
                streamed: Promise.resolve("streamed-ok"),
              };
            }

            export async function action({ request }) {
              let formData = await request.formData();
              let intent = String(formData.get("intent") ?? "");
              if (intent === "form") state.count++;
              if (intent === "fetcher") state.fetcherCount++;
              if (intent === "submit") state.submitCount++;
              if (intent === "probe") {
                state.actionPayload = String(formData.get("value") ?? "");
              }
              return { intent };
            }

            export function ServerComponent({ loaderData }) {
              return (
                <main>
                  <h1>Server Component Works</h1>
                  <p data-middleware-posts>{loaderData.middlewarePosts}</p>
                  <p data-server-count>server:{loaderData.count}</p>
                  <Suspense fallback={<p>loading...</p>}>
                    <Await resolve={loaderData.streamed}>
                      {(val) => <p data-streamed>{val}</p>}
                    </Await>
                  </Suspense>
                  <ClientControls
                    count={loaderData.count}
                    fetcherCount={loaderData.fetcherCount}
                    submitCount={loaderData.submitCount}
                    actionPayload={loaderData.actionPayload}
                  />
                </main>
              );
            }
          `,
          "app/routes/no-action.tsx": js`
            export function ServerComponent() {
              return <h1>No Action Route</h1>;
            }
          `,
        },
      });
      appFixture = await createAppFixture(fixture);
    });

    test.afterAll(() => {
      appFixture?.close();
    });

    test("refuses JS-initiated rsc-action-id POSTs with 400 before middleware runs", async ({
      request,
    }) => {
      let beforeHtml = await (
        await request.get(`${appFixture!.serverUrl}/`)
      ).text();
      let beforeMatch = beforeHtml.match(/data-middleware-posts[^>]*>(\d+)</);
      let beforePosts = Number(beforeMatch?.[1] ?? 0);

      let response = await request.post(`${appFixture!.serverUrl}/`, {
        headers: {
          "rsc-action-id": "some-module#someAction",
          Accept: "text/x-component",
          "Content-Type": "text/plain;charset=UTF-8",
        },
        data: "[]",
      });
      expect(response.status()).toBe(400);
      expect(await response.text()).toBe("Bad Request");

      let afterHtml = await (
        await request.get(`${appFixture!.serverUrl}/`)
      ).text();
      let afterMatch = afterHtml.match(/data-middleware-posts[^>]*>(\d+)</);
      expect(Number(afterMatch?.[1] ?? -1)).toBe(beforePosts);
    });

    test("does not decode no-JS $ACTION_* form POSTs (405 without route action, route action runs when present)", async ({
      request,
    }) => {
      // Route without an action -> 405 Method Not Allowed
      let noActionRes = await request.post(
        `${appFixture!.serverUrl}/no-action`,
        {
          form: {
            "$ACTION_ID_fake#fn": "",
            value: "test",
          },
        },
      );
      expect(noActionRes.status()).toBe(405);

      // Route with an action -> falls through to the route action
      let withActionRes = await request.post(
        `${appFixture!.serverUrl}/?index`,
        {
          form: {
            "$ACTION_ID_fake#fn": "",
            intent: "probe",
            value: "handled-by-route-action",
          },
        },
      );
      expect(withActionRes.status()).toBe(200);
      expect(await withActionRes.text()).toContain("handled-by-route-action");
    });

    test("keeps route actions (<Form>, useFetcher, useSubmit), loaders, Server Components, streaming, and client-only form actions working", async ({
      page,
    }) => {
      let app = new PlaywrightFixture(appFixture!, page);
      await app.goto("/");

      await expect(page.locator("h1")).toHaveText("Server Component Works");
      await expect(page.locator("[data-streamed]")).toHaveText("streamed-ok");

      // <Form> submission + Server Component & loader revalidation
      await page.click("[data-route-form-btn]");
      await expect(page.locator("[data-loader-count]")).toHaveText("1");
      await expect(page.locator("[data-server-count]")).toHaveText("server:1");

      // useFetcher submission + revalidation
      await page.click("[data-fetcher-btn]");
      await expect(page.locator("[data-fetcher-count]")).toHaveText("1");

      // useSubmit submission + revalidation
      await page.click("[data-submit-btn]");
      await expect(page.locator("[data-submit-count]")).toHaveText("1");

      // Client-only <form action={fn}>
      await page.click("[data-client-form-btn]");
      await expect(page.locator("[data-client-form-value]")).toHaveText(
        "from-client-form",
      );

      // Client-only useActionState
      await page.click("[data-client-action-state-btn]");
      await expect(page.locator("[data-client-action-state]")).toHaveText("2");
    });
  });

  test.describe("unstable_serverFunctions: false (build enforcement)", () => {
    test("fails the build on a module-level 'use server' file in app code", async () => {
      let cwd = await createProject(
        {
          "react-router.config.ts": reactRouterConfig({
            unstable_serverFunctions: false,
          }),
          "app/actions.ts": js`
            "use server";
            export async function doSomething() {
              return "nope";
            }
          `,
          "app/routes/_index.tsx": js`
            import { doSomething } from "../actions";

            export function ServerComponent() {
              return (
                <form action={doSomething}>
                  <button type="submit">Run</button>
                </form>
              );
            }
          `,
        },
        "rsc-vite-framework",
      );

      let result = build({ cwd });
      expect(result.status).not.toBe(0);
      let output = `${result.stdout.toString()}\n${result.stderr.toString()}`;
      expect(output).toContain('"use server" directive is not allowed');
      expect(output).toContain("app/actions.ts");
    });

    test("fails the build on an inline 'use server' function in app code", async () => {
      let cwd = await createProject(
        {
          "react-router.config.ts": reactRouterConfig({
            unstable_serverFunctions: false,
          }),
          "app/routes/_index.tsx": js`
            export function ServerComponent() {
              async function inlineAction() {
                "use server";
                return "nope";
              }
              return (
                <form action={inlineAction}>
                  <button type="submit">Run</button>
                </form>
              );
            }
          `,
        },
        "rsc-vite-framework",
      );

      let result = build({ cwd });
      expect(result.status).not.toBe(0);
      let output = `${result.stdout.toString()}\n${result.stderr.toString()}`;
      expect(output).toContain('"use server" directive is not allowed');
      expect(output).toContain("app/routes/_index.tsx");
    });

    test("fails the build on a 'use server' module imported from node_modules", async () => {
      let cwd = await createProject(
        {
          "react-router.config.ts": reactRouterConfig({
            unstable_serverFunctions: false,
          }),
          "node_modules/fake-server-fn-pkg/package.json": JSON.stringify({
            name: "fake-server-fn-pkg",
            version: "1.0.0",
            type: "module",
            main: "./index.js",
            peerDependencies: {
              react: "*",
            },
          }),
          "node_modules/fake-server-fn-pkg/index.js": js`
            "use server";
            export async function depAction() {
              return "from-dep";
            }
          `,
          "app/client-consumer.tsx": js`
            "use client";
            import { depAction } from "fake-server-fn-pkg";

            export function ClientConsumer() {
              return (
                <form action={depAction}>
                  <button type="submit">Run</button>
                </form>
              );
            }
          `,
          "app/routes/_index.tsx": js`
            import { ClientConsumer } from "../client-consumer";

            export function ServerComponent() {
              return <ClientConsumer />;
            }
          `,
        },
        "rsc-vite-framework",
      );

      let result = build({ cwd });
      expect(result.status).not.toBe(0);
      let output = `${result.stdout.toString()}\n${result.stderr.toString()}`;
      expect(output).toContain('"use server" directive is not allowed');
      expect(output).toContain("node_modules/fake-server-fn-pkg/index.js");
    });
  });

  test("fails the build on a module-level 'use server' directive in a route module", async () => {
    let cwd = await createProject(
      {
        "react-router.config.ts": reactRouterConfig({
          unstable_serverFunctions: false,
        }),
        "app/routes/_index.tsx": js`
          "use server";
          export async function loader() {
            return null;
          }
          export async function ServerComponent() {
            return <h1>Index</h1>;
          }
        `,
      },
      "rsc-vite-framework",
    );

    let result = build({ cwd });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).toContain(
      '"use server" directive is not allowed in app/routes/_index.tsx',
    );
  });

  test("errors in dev when a 'use server' module is loaded", async () => {
    let port = await getPort();
    let cwd = await createProject(
      {
        "vite.config.ts": await viteConfig.basic({
          port,
          templateName: "rsc-vite-framework",
          base: "/base/",
        }),
        "react-router.config.ts": reactRouterConfig({
          unstable_serverFunctions: false,
          basename: "/base/",
        }),
        // Wrapping the default entry passes the entry check
        "app/entry.rsc.tsx": js`
          import entry from "@react-router/dev/config/default-rsc-entries/entry.rsc";
          export default { fetch: (request) => entry.fetch(request) };
        `,
        "app/actions.ts": js`
          "use server";
          export async function doSomething() {}
        `,
        "app/routes/ok.tsx": js`
          export function ServerComponent() {
            return <h1>Dev works</h1>;
          }
          export async function action() {
            return null;
          }
        `,
        "app/routes/bad.tsx": js`
          import { doSomething } from "../actions";
          export function ServerComponent() {
            return <form action={doSomething} />;
          }
        `,
      },
      "rsc-vite-framework",
    );
    let stop = await dev({ cwd, port, basename: "/base/" });
    try {
      let ok = await fetch(`http://localhost:${port}/base/ok`);
      expect(ok.status).toBe(200);
      expect(await ok.text()).toContain("Dev works");

      // Changing the config invalidates modules that the entry check walks
      await writeFile(
        path.join(cwd, "react-router.config.ts"),
        reactRouterConfig({
          unstable_serverFunctions: false,
          basename: "/base/",
          routeDiscovery: { mode: "initial" },
        }),
      );
      let failures: string[] = [];
      let waitForText = (pattern: RegExp) =>
        expect
          .poll(async () => {
            let response = await fetch(`http://localhost:${port}/base/ok`);
            let text = await response.text();
            if (response.status !== 200) failures.push(text);
            return pattern.test(text);
          })
          .toBe(true);
      await waitForText(/routeDiscovery[^}]*initial/);

      let route = path.join(cwd, "app/routes/ok.tsx");
      let source = readFileSync(route, "utf-8");
      await writeFile(route, source.replace("Dev works", "Dev updated"));
      await waitForText(/Dev updated/);
      expect(failures).toEqual([]);

      let call = await fetch(`http://localhost:${port}/base/ok`, {
        method: "POST",
        headers: { "rsc-action-id": "/app/actions.ts#doSomething" },
        body: "[]",
      });
      expect(call.status).toBe(400);

      let bad = await fetch(`http://localhost:${port}/base/bad`);
      expect(bad.status).toBe(500);
      expect(await bad.text()).toContain("app/actions.ts");
    } finally {
      stop();
    }
  });

  test.describe("custom entry.rsc", () => {
    let entry = (importFlag: string, passFlag: string) => js`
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
      ${importFlag}

      export default {
        async fetch(request) {
          let response = await matchRSCServerRequest({
            createTemporaryReferenceSet,
            decodeAction,
            decodeFormState,
            decodeReply,
            loadServerAction,
            request,
            routes,
            ${passFlag}
            generateResponse(match, options) {
              return new Response(renderToReadableStream(match.payload, options), {
                status: match.statusCode,
                headers: match.headers,
              });
            },
          });
          let ssr = await import.meta.viteRsc.loadModule("ssr", "index");
          return ssr.generateHTML(request, response);
        },
      };
    `;
    let config = reactRouterConfig({ unstable_serverFunctions: false });
    let index = js`
      export function ServerComponent() {
        return <h1>Index</h1>;
      }
    `;
    // Importing the value in a route doesn't mean the entry uses it
    let flagRoute = js`
      import serverFunctions from "virtual:react-router/unstable_rsc/server-functions";
      export function ServerComponent() {
        return <h1>{String(serverFunctions)}</h1>;
      }
    `;
    let message = "app/entry.rsc.tsx must opt out of Server Functions";

    test("fails the build when it doesn't load the config value", async () => {
      let cwd = await createProject(
        {
          "react-router.config.ts": config,
          "app/entry.rsc.tsx": entry("", ""),
          "app/routes/_index.tsx": index,
          "app/routes/flag.tsx": flagRoute,
        },
        "rsc-vite-framework",
      );
      let result = build({ cwd });
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}\n${result.stderr}`).toContain(message);
    });

    test("errors in dev when it doesn't load the config value", async () => {
      let port = await getPort();
      let cwd = await createProject(
        {
          "vite.config.ts": await viteConfig.basic({
            port,
            templateName: "rsc-vite-framework",
          }),
          "react-router.config.ts": config,
          "app/entry.rsc.tsx": entry("", ""),
          "app/routes/_index.tsx": index,
        },
        "rsc-vite-framework",
      );
      let stop = await dev({ cwd, port });
      try {
        let response = await fetch(`http://localhost:${port}/`);
        expect(response.status).toBe(500);
        expect(await response.text()).toContain(message);
      } finally {
        stop();
      }
    });

    for (let [name, source] of [
      [
        "passes the config value",
        entry(
          'import serverFunctions from "virtual:react-router/unstable_rsc/server-functions";',
          "serverFunctions,",
        ),
      ],
      [
        "wraps the default entry",
        js`
          import entry from "@react-router/dev/config/default-rsc-entries/entry.rsc";
          export default { fetch: (request) => entry.fetch(request) };
        `,
      ],
    ]) {
      test(`refuses Server Function calls when it ${name}`, async () => {
        let fixture = await createFixture({
          templateName: "rsc-vite-framework",
          files: {
            "react-router.config.ts": config,
            "app/entry.rsc.tsx": source,
            "app/routes/_index.tsx": index,
          },
        });
        let page = await fixture.requestDocument("/");
        expect(await page.text()).toContain("<h1>Index</h1>");
        for (let url of ["/", "/_.rsc"]) {
          let call = await fixture.requestDocument(url, {
            method: "POST",
            headers: { "rsc-action-id": "a#b" },
            body: "[]",
          });
          expect(call.status).toBe(400);
        }
      });
    }
  });

  test("rejects presets in RSC Framework Mode without running them", async () => {
    let cwd = await createProject(
      {
        "react-router.config.ts": js`
          export default {
            presets: [{
              name: "preset",
              reactRouterConfig() {
                throw new Error("preset ran");
              },
            }],
          };
        `,
      },
      "rsc-vite-framework",
    );
    let result = build({ cwd });
    expect(result.status).not.toBe(0);
    let output = `${result.stdout}\n${result.stderr}`;
    expect(output).toContain("RSC Framework Mode does not currently support");
    expect(output).not.toContain("preset ran");
  });

  // External dependencies aren't transformed, so the build doesn't check them,
  // but that also means their functions never become Server Functions
  test("does not expose 'use server' functions from external dependencies", async () => {
    let fixture = await createFixture({
      templateName: "rsc-vite-framework",
      files: {
        "react-router.config.ts": reactRouterConfig({
          unstable_serverFunctions: false,
        }),
        "node_modules/external-server-fn-pkg/package.json": JSON.stringify({
          name: "external-server-fn-pkg",
          version: "1.0.0",
          type: "module",
          main: "./index.js",
        }),
        "node_modules/external-server-fn-pkg/index.js": js`
          "use server";
          let calls = 0;
          export async function depAction() {
            return ++calls;
          }
          export async function getCalls() {
            return calls;
          }
        `,
        "app/routes/external.tsx": js`
          import { depAction, getCalls } from "external-server-fn-pkg";

          export async function loader() {
            return Response.json({
              calls: await getCalls(),
              registered: "$$typeof" in depAction || "$$id" in depAction,
            });
          }

          export async function action() {
            return Response.json({ handledBy: "route action" });
          }
        `,
      },
    });

    // Make sure the dependency is external, so this covers the unchecked case
    let serverFiles = globSync("build/server/**/*.js", {
      cwd: fixture.projectDir,
    }).map((file) =>
      readFileSync(path.join(fixture.projectDir, file), "utf-8"),
    );
    expect(
      serverFiles.some((code) =>
        /from\s*["']external-server-fn-pkg["']/.test(code),
      ),
    ).toBe(true);

    let id = "node_modules/external-server-fn-pkg/index.js#depAction";
    let enhanced = await fixture.requestDocument("/external", {
      method: "POST",
      headers: { "rsc-action-id": id },
      body: "[]",
    });
    expect(enhanced.status).toBe(400);

    let form = await fixture.requestDocument("/external", {
      method: "POST",
      body: new URLSearchParams({ [`$ACTION_ID_${id}`]: "" }),
    });
    expect(await form.json()).toEqual({ handledBy: "route action" });

    let response = await fixture.requestDocument("/external");
    expect(await response.json()).toEqual({ calls: 0, registered: false });
  });

  for (let [source, config] of [
    ["config", "{ unstable_serverFunctions: false }"],
    [
      "preset",
      `{
        presets: [{
          name: "preset",
          reactRouterConfig: () => ({ unstable_serverFunctions: false }),
        }],
      }`,
    ],
  ]) {
    test(`rejects unstable_serverFunctions from a ${source} without the RSC plugin`, async () => {
      let cwd = await createProject(
        { "react-router.config.ts": `export default ${config};` },
        "vite-8-template",
      );

      let result = build({ cwd });
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}\n${result.stderr}`).toContain(
        "The `unstable_serverFunctions` config is only supported in RSC Framework Mode.",
      );
    });
  }

  test.describe("default (server functions enabled)", () => {
    let fixture: Fixture;
    let appFixture: AppFixture | undefined;

    test.beforeAll(async () => {
      fixture = await createFixture({
        templateName: "rsc-vite-framework",
        files: {
          "app/actions.ts": js`
            "use server";

            let count = 0;

            export async function getCount() {
              return count;
            }

            export async function increment() {
              count++;
              return count;
            }
          `,
          "app/routes/_index.tsx": js`
            import { getCount, increment } from "../actions";

            export async function loader() {
              return { count: await getCount() };
            }

            export function ServerComponent({ loaderData }) {
              return (
                <div>
                  <p data-sf-count>{loaderData.count}</p>
                  <form action={increment}>
                    <button type="submit" data-sf-btn>
                      Increment
                    </button>
                  </form>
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

    test("supports JS-initiated and no-JS server functions by default", async ({
      page,
      browser,
    }) => {
      // JS-initiated call
      let app = new PlaywrightFixture(appFixture!, page);
      await app.goto("/");
      await expect(page.locator("[data-sf-count]")).toHaveText("0");
      await page.click("[data-sf-btn]");
      await expect(page.locator("[data-sf-count]")).toHaveText("1");

      // No-JS progressive enhancement call
      let noJsContext = await browser.newContext({ javaScriptEnabled: false });
      let noJsPage = await noJsContext.newPage();
      await noJsPage.goto(`${appFixture!.serverUrl}/`);
      await expect(noJsPage.locator("[data-sf-count]")).toHaveText("1");
      await noJsPage.click("[data-sf-btn]");
      await expect(noJsPage.locator("[data-sf-count]")).toHaveText("2");
      await noJsContext.close();
    });
  });
});
