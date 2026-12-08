import fs from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";

import type { Files, TemplateName } from "./helpers/vite.js";
import { test, createEditor, viteConfig } from "./helpers/vite.js";

const templateName = "rsc-vite-framework" as const satisfies TemplateName;

test.describe("Vite HMR & HDR (RSC)", () => {
  test("preserves client middleware during route HMR", async ({
    page,
    dev,
  }) => {
    let files: Files = async ({ port }) => ({
      "vite.config.js": await viteConfig.basic({ port, templateName }),
      "app/routes.ts": `
        import { route } from "@react-router/dev/routes";
        export default [
          route("parent", "routes/parent.tsx", [
            route(":child", "routes/child.tsx"),
          ]),
        ];
      `,
      "app/context.ts": `
        import { createContext } from "react-router";
        export const testContext = createContext("unset");
      `,
      "app/middleware.ts": `
        import { testContext } from "./context";
        export const clientMiddleware = [
          ({ context }) => {
            context.set(testContext, "middleware: 0");
          },
        ];
      `,
      "app/routes/parent.tsx": `
        import { Link, Outlet } from "react-router";
        export { clientMiddleware } from "../middleware";

        export default function Parent() {
          return (
            <>
              <h1>Parent: 0</h1>
              <Link to="/parent/a">A</Link>
              <Link to="/parent/b">B</Link>
              <Outlet />
            </>
          );
        }
      `,
      "app/routes/child.tsx": `
        import { useLoaderData } from "react-router";
        import { testContext } from "../context";

        export function clientLoader({ context, params }) {
          return params.child + ": " + context.get(testContext);
        }

        export default function Child() {
          return <p data-context>{useLoaderData()}</p>;
        }
      `,
    });
    let { cwd, port } = await dev(files, templateName);
    let edit = createEditor(cwd);
    let documentRequests: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "document") {
        documentRequests.push(request.url());
      }
    });

    await page.goto(`http://localhost:${port}/parent/a`, {
      waitUntil: "networkidle",
    });
    await expect(page.locator("[data-context]")).toHaveText("a: middleware: 0");

    // Under load, the HMR update can take longer than the assertion timeout to
    // reach the browser, so wait for Vite to apply it before asserting
    let hmrUpdated = page.waitForEvent("console", (message) =>
      message
        .text()
        .endsWith(
          "hot updated: /app/routes/parent.tsx?client-route-module=shared",
        ),
    );
    await edit("app/routes/parent.tsx", (contents) =>
      contents.replace("Parent: 0", "Parent: 1"),
    );
    await hmrUpdated;
    await expect(page.getByRole("heading")).toHaveText("Parent: 1");
    expect(documentRequests).toHaveLength(1);
    await page.getByRole("link", { name: "B", exact: true }).click();
    await expect(page.locator("[data-context]")).toHaveText("b: middleware: 0");
    expect(page.errors).toEqual([]);
  });

  test("vite dev", async ({ page, dev }) => {
    let files: Files = async ({ port }) => ({
      "vite.config.js": await viteConfig.basic({ port, templateName }),
      "app/routes/hmr/route.tsx": `
        // imports
        import { Mounted } from "./route.client";

        // loader

        export function ServerComponent() {
          return (
            <div id="index">
              <h2 data-title>Index</h2>
              <input />
              <Mounted />
              <p data-hmr>HMR updated: 0</p>
              {/* elements */}
            </div>
          );
        }
      `,
      "app/routes/hmr/route.client.tsx": `
        "use client";
        
        import { useState, useEffect } from "react";

        export function Mounted() {
          const [mounted, setMounted] = useState(false);
          useEffect(() => {
            setMounted(true);
          }, []);

          return <p data-mounted>Mounted: {mounted ? "yes" : "no"}</p>;
        }
      `,
    });
    let { cwd, port } = await dev(files, templateName);
    let edit = createEditor(cwd);

    // setup: initial render
    await page.goto(`http://localhost:${port}/hmr`, {
      waitUntil: "networkidle",
    });
    await expect(page.locator("#index [data-title]")).toHaveText("Index");

    // setup: hydration
    await expect(page.locator("#index [data-mounted]")).toHaveText(
      "Mounted: yes",
    );

    // setup: browser state
    let hmrStatus = page.locator("#index [data-hmr]");

    await expect(hmrStatus).toHaveText("HMR updated: 0");
    let input = page.locator("#index input");
    await expect(input).toBeVisible();
    await input.type("stateful");
    expect(page.errors).toEqual([]);

    // route: HMR
    await edit("app/routes/hmr/route.tsx", (contents) =>
      contents.replace("HMR updated: 0", "HMR updated: 1"),
    );
    await page.waitForLoadState("networkidle");

    await expect(hmrStatus).toHaveText("HMR updated: 1");
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // route: add loader
    await edit("app/routes/hmr/route.tsx", (contents) =>
      contents
        .replace(
          "// loader",
          `// loader\nexport const loader = () => ({ message: "HDR updated: 0" });`,
        )
        .replace(
          "export function ServerComponent() {",
          `export function ServerComponent({ loaderData }: { loaderData: { message: string } }) {`,
        )
        .replace(
          "{/* elements */}",
          `{/* elements */}\n<p data-hdr>{loaderData.message}</p>`,
        ),
    );
    await page.waitForLoadState("networkidle");
    let hdrStatus = page.locator("#index [data-hdr]");
    await expect(hdrStatus).toHaveText("HDR updated: 0");
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // route: HDR
    await edit("app/routes/hmr/route.tsx", (contents) =>
      contents.replace("HDR updated: 0", "HDR updated: 1"),
    );
    await page.waitForLoadState("networkidle");
    await expect(hdrStatus).toHaveText("HDR updated: 1");
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // route: HMR + HDR
    await edit("app/routes/hmr/route.tsx", (contents) =>
      contents
        .replace("HMR updated: 1", "HMR updated: 2")
        .replace("HDR updated: 1", "HDR updated: 2"),
    );
    await page.waitForLoadState("networkidle");
    await expect(hmrStatus).toHaveText("HMR updated: 2");
    await expect(hdrStatus).toHaveText("HDR updated: 2");
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // create new non-route imported server component
    await fs.writeFile(
      path.join(cwd, "app/imported-server-component.tsx"),
      `
        import { ImportedServerComponentClientMounted } from "./imported-server-component-client";

        export function ImportedServerComponent() {
          return (
            <div>
              <p data-imported-server-component>Imported Server Component HMR: 0</p>
              <ImportedServerComponentClientMounted />
            </div>
          );
        }
     `,
      "utf8",
    );
    await fs.writeFile(
      path.join(cwd, "app/imported-server-component-client.tsx"),
      `
        "use client";
        
        import { useState, useEffect } from "react";

        export function ImportedServerComponentClientMounted() {
          const [mounted, setMounted] = useState(false);
          useEffect(() => {
            setMounted(true);
          }, []);

          return (
            <p data-imported-server-component-client-mounted>
              Imported Server Component Client Mounted: {mounted ? "yes" : "no"}
            </p>
          );
        }
      `,
      "utf8",
    );
    await edit("app/routes/hmr/route.tsx", (contents) =>
      contents
        .replace(
          "// imports",
          `// imports\nimport { ImportedServerComponent } from "../../imported-server-component";`,
        )
        .replace(
          "{/* elements */}",
          "{/* elements */}\n<ImportedServerComponent />",
        ),
    );
    await page.waitForLoadState("networkidle");
    let serverComponent = page.locator(
      "#index [data-imported-server-component]",
    );
    let importedServerComponentClientMounted = page.locator(
      "#index [data-imported-server-component-client-mounted]",
    );
    await expect(serverComponent).toBeVisible();
    await expect(serverComponent).toHaveText(
      "Imported Server Component HMR: 0",
    );
    await expect(importedServerComponentClientMounted).toBeVisible();
    await expect(importedServerComponentClientMounted).toHaveText(
      "Imported Server Component Client Mounted: yes",
    );
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // non-route imported server component: HMR
    await edit("app/imported-server-component.tsx", (contents) =>
      contents.replace(
        "Imported Server Component HMR: 0",
        "Imported Server Component HMR: 1",
      ),
    );
    await page.waitForLoadState("networkidle");
    await expect(serverComponent).toHaveText(
      "Imported Server Component HMR: 1",
    );
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // create new non-route imported client component
    await fs.writeFile(
      path.join(cwd, "app/imported-client-component.tsx"),
      `
        "use client";
        
        import { useState } from "react";

        export function ImportedClientComponent() {
          const [count, setCount] = useState(0);
          return (
            <div>
              <p data-imported-client-component>Imported Client Component HMR: 0</p>
              <button data-imported-client-component-button onClick={() => setCount(count + 1)}>
                Count: {count}
              </button>
            </div>
          );
        }
      `,
      "utf8",
    );
    await edit("app/routes/hmr/route.tsx", (contents) =>
      contents
        .replace(
          "// imports",
          `// imports\nimport { ImportedClientComponent } from "../../imported-client-component";`,
        )
        .replace(
          "{/* elements */}",
          "{/* elements */}\n<ImportedClientComponent />",
        ),
    );
    await page.waitForLoadState("networkidle");
    let clientComponent = page.locator(
      "#index [data-imported-client-component]",
    );
    let clientButton = page.locator(
      "#index [data-imported-client-component-button]",
    );
    await expect(clientComponent).toBeVisible();
    await expect(clientComponent).toHaveText(
      "Imported Client Component HMR: 0",
    );
    await expect(clientButton).toHaveText("Count: 0");
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // non-route imported client component: HMR
    await edit("app/imported-client-component.tsx", (contents) =>
      contents.replace(
        "Imported Client Component HMR: 0",
        "Imported Client Component HMR: 1",
      ),
    );
    await page.waitForLoadState("networkidle");
    await expect(clientComponent).toHaveText(
      "Imported Client Component HMR: 1",
    );
    await expect(clientButton).toHaveText("Count: 0");
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // non-route imported client component: state preservation
    await clientButton.click();
    await expect(clientButton).toHaveText("Count: 1");
    await edit("app/imported-client-component.tsx", (contents) =>
      contents.replace(
        "Imported Client Component HMR: 1",
        "Imported Client Component HMR: 2",
      ),
    );
    await page.waitForLoadState("networkidle");
    await expect(clientComponent).toHaveText(
      "Imported Client Component HMR: 2",
    );
    await expect(clientButton).toHaveText("Count: 1");
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // create new non-route server module
    await fs.writeFile(
      path.join(cwd, "app/indirect-hdr-dep.ts"),
      `export const indirect = "indirect 0"`,
      "utf8",
    );
    await fs.writeFile(
      path.join(cwd, "app/direct-hdr-dep.ts"),
      `
        import { indirect } from "./indirect-hdr-dep"
        export const direct = "direct 0 & " + indirect
      `,
      "utf8",
    );
    await edit("app/routes/hmr/route.tsx", (contents) =>
      contents
        .replace(
          "// imports",
          `// imports\nimport { direct } from "../../direct-hdr-dep"`,
        )
        .replace(
          `{ message: "HDR updated: 2" }`,
          `{ message: "HDR updated: " + direct }`,
        )
        .replace(`HDR updated: 2`, `HDR updated: direct 0 & indirect 0`),
    );
    await page.waitForLoadState("networkidle");
    await expect(hdrStatus).toHaveText("HDR updated: direct 0 & indirect 0");
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // non-route: HDR for direct dependency
    await edit("app/direct-hdr-dep.ts", (contents) =>
      contents.replace("direct 0 &", "direct 1 &"),
    );
    await page.waitForLoadState("networkidle");
    await expect(hdrStatus).toHaveText("HDR updated: direct 1 & indirect 0");
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // non-route: HDR for indirect dependency
    await edit("app/indirect-hdr-dep.ts", (contents) =>
      contents.replace("indirect 0", "indirect 1"),
    );
    await page.waitForLoadState("networkidle");
    await expect(hdrStatus).toHaveText("HDR updated: direct 1 & indirect 1");
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // everything everywhere all at once
    await Promise.all([
      edit("app/routes/hmr/route.tsx", (contents) =>
        contents
          .replace("HMR updated: 2", "HMR updated: 3")
          .replace("HDR updated: ", "HDR updated: route & "),
      ),
      edit("app/imported-server-component.tsx", (contents) =>
        contents.replace(
          "Imported Server Component HMR: 1",
          "Imported Server Component HMR: 2",
        ),
      ),
      edit("app/imported-client-component.tsx", (contents) =>
        contents.replace(
          "Imported Client Component HMR: 2",
          "Imported Client Component HMR: 3",
        ),
      ),
      edit("app/direct-hdr-dep.ts", (contents) =>
        contents.replace("direct 1 &", "direct 2 &"),
      ),
      edit("app/indirect-hdr-dep.ts", (contents) =>
        contents.replace("indirect 1", "indirect 2"),
      ),
    ]);
    await page.waitForLoadState("networkidle");
    await expect(hmrStatus).toHaveText("HMR updated: 3");
    await expect(serverComponent).toHaveText(
      "Imported Server Component HMR: 2",
    );
    await expect(clientComponent).toHaveText(
      "Imported Client Component HMR: 3",
    );
    await expect(clientButton).toBeVisible();
    await expect(hdrStatus).toHaveText(
      "HDR updated: route & direct 2 & indirect 2",
    );
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);

    // switch from server-first to client route
    const waitPromise = page.waitForLoadState("load");
    await edit("app/routes/hmr/route.tsx", (contents) =>
      contents
        .replace(
          "export function ServerComponent",
          "export default function ClientComponent",
        )
        .replace("HMR updated: 3", "Client Route HMR: 0"),
    );
    await waitPromise;
    // await page.waitForLoadState("networkidle");
    await expect(page.locator("#index [data-mounted]")).toHaveText(
      "Mounted: yes",
    );
    await expect(hmrStatus).toHaveText("Client Route HMR: 0");
  });

  test("keeps a route's split client exports through HMR", async ({
    page,
    dev,
  }) => {
    const files: Files = async ({ port }) => ({
      // Without Fast Refresh, HMR updates route modules instead of reloading
      "vite.config.js": `
        import { unstable_reactRouterRSC as reactRouterRSC } from "@react-router/dev/vite";
        import rsc from "@vitejs/plugin-rsc";

        export default {
          ${await viteConfig.server({ port })}
          plugins: [
            reactRouterRSC({ __runningWithinTheReactRouterMonoRepo: true }),
            rsc(),
          ],
        };
      `,
      "app/routes.ts": `
        import { index } from "@react-router/dev/routes";

        export default [index("./routes/index.tsx")];
      `,
      "app/context.ts": `
        import { createContext } from "react-router";
        export const testContext = createContext("unset");
      `,
      "app/message.ts": `
        export const message = "Message: before";
      `,
      // `clientMiddleware`, `clientLoader` and `clientAction` are each split
      // into their own route module chunk
      "app/routes/index.tsx": `
        import { Form, Link } from "react-router";
        import { testContext } from "../context";
        import { message } from "../message";

        export const clientMiddleware = [
          ({ context }) => {
            context.set(testContext, "middleware v1");
          },
        ];

        export function clientLoader({ context }) {
          window.clientLoaderCalls = (window.clientLoaderCalls ?? 0) + 1;
          return {
            calls: window.clientLoaderCalls,
            loader: "loader v1, " + context.get(testContext),
            message,
          };
        }

        export function clientAction() {
          return "action v1";
        }

        export function shouldRevalidate({ nextUrl }) {
          return nextUrl.searchParams.has("reload");
        }

        export function meta() {
          return [{ title: "Title v1" }];
        }

        export function links() {
          return [{ rel: "help", href: "/help-v1" }];
        }

        export default function Index({ loaderData, actionData }) {
          return (
            <>
              <p data-message>{loaderData.message}</p>
              <p data-calls>{loaderData.calls}</p>
              <p data-loader>{loaderData.loader}</p>
              <p data-action>{actionData}</p>
              <Link to="?skip">Skip</Link>
              <Link to="?reload">Reload</Link>
              <Form method="post"><button>Submit</button></Form>
            </>
          );
        }
      `,
    });
    const { cwd, port } = await dev(files, templateName);
    const edit = createEditor(cwd);
    const hotUpdated = (chunk: string) =>
      page.waitForEvent("console", (message) =>
        message
          .text()
          .endsWith(
            `hot updated: /app/routes/index.tsx?client-route-module=${chunk}`,
          ),
      );
    const documentRequests: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "document") {
        documentRequests.push(request.url());
      }
    });

    await page.goto(`http://localhost:${port}/`, {
      waitUntil: "networkidle",
    });
    const message = page.locator("[data-message]");
    const calls = page.locator("[data-calls]");
    await expect(message).toHaveText("Message: before");
    await expect(calls).toHaveText("1");

    const expectRouteExports = async () => {
      // `clientLoader` and `clientMiddleware`
      let callsBefore = Number(await calls.textContent());
      await page.getByRole("link", { name: "Reload" }).click();
      await expect(calls).toHaveText(String(callsBefore + 1));
      await expect(page.locator("[data-loader]")).toHaveText(
        "loader v2, middleware v2",
      );
      // `shouldRevalidate`
      await page.getByRole("link", { name: "Skip" }).click();
      await page.waitForURL(/\?skip$/);
      await page.waitForLoadState("networkidle");
      await expect(calls).toHaveText(String(callsBefore + 1));
      // `clientAction`
      await page.getByRole("button", { name: "Submit" }).click();
      await expect(page.locator("[data-action]")).toHaveText("action v2");
      // `meta` and `links`
      await expect(page).toHaveTitle("Title v2");
      await expect(page.locator('link[rel="help"]')).toHaveAttribute(
        "href",
        "/help-v2",
      );
    };

    // Updates every chunk
    let updates: Promise<unknown> = Promise.all(
      ["shared", "clientMiddleware", "clientLoader", "clientAction"].map(
        hotUpdated,
      ),
    );
    await edit("app/routes/index.tsx", (contents) =>
      contents.replaceAll("v1", "v2"),
    );
    await updates;
    await expectRouteExports();

    // Updates only the `clientLoader` chunk
    updates = hotUpdated("clientLoader");
    await edit("app/message.ts", (contents) =>
      contents.replace("Message: before", "Message: after"),
    );
    await updates;
    await page.getByRole("link", { name: "Reload" }).click();
    await expect(message).toHaveText("Message: after");
    await expectRouteExports();

    expect(documentRequests).toHaveLength(1);
    expect(page.errors).toEqual([]);
  });

  test("keeps routes discovered between HMR updates", async ({ page, dev }) => {
    const files: Files = async ({ port }) => ({
      "vite.config.js": await viteConfig.basic({ port, templateName }),
      "app/routes.ts": `
        import { index, route } from "@react-router/dev/routes";

        export default [
          index("./routes/index.tsx"),
          route("other", "./routes/other.tsx"),
        ];
      `,
      "app/routes/index.tsx": `
        import { Link } from "react-router";

        export default function Index() {
          return <h1>Index: 0</h1>;
        }
      `,
      "app/routes/other.tsx": `
        export default function Other() {
          return <h1>Other</h1>;
        }
      `,
    });
    const { cwd, port } = await dev(files, templateName);
    const edit = createEditor(cwd);

    await page.goto(`http://localhost:${port}/`, {
      waitUntil: "networkidle",
    });
    const heading = page.getByRole("heading");

    // Fast Refresh renders the link, which discovers the route
    const discovered = page.waitForResponse((response) =>
      response.url().includes("/other.manifest"),
    );
    await edit("app/routes/index.tsx", (contents) =>
      contents.replace(
        "<h1>Index: 0</h1>",
        `<><h1>Index: 1</h1><Link to="/other">Other</Link></>`,
      ),
    );
    await expect(heading).toHaveText("Index: 1");
    await discovered;
    await page.waitForFunction(
      () => "routes/other" in (window as any).__reactRouterDataRouter.manifest,
    );

    await edit("app/routes/index.tsx", (contents) =>
      contents.replace("Index: 1", "Index: 2"),
    );
    await expect(heading).toHaveText("Index: 2");
    await page.getByRole("link", { name: "Other" }).click();
    await expect(heading).toHaveText("Other");
    expect(page.errors).toEqual([]);
  });

  test("Fast Refreshes a route component without a loader", async ({
    page,
    dev,
  }) => {
    const files: Files = async ({ port }) => ({
      "vite.config.js": await viteConfig.basic({ port, templateName }),
      "app/routes.ts": `
        import { index, layout, route } from "@react-router/dev/routes";

        export default [
          layout("./routes/layout.tsx", [
            route("apps", "./routes/apps/layout.tsx", [
              index("./routes/apps/index.tsx"),
            ]),
          ]),
        ];
      `,
      "app/routes/layout.tsx": `
        import { Outlet } from "react-router";

        export function loader() {
          return { ready: true };
        }

        export default function Layout() {
          return <main><h1>Apps</h1><Outlet /></main>;
        }
      `,
      "app/routes/apps/layout.tsx": `
        import { Outlet } from "react-router";

        export default function AppsLayout() {
          return <Outlet />;
        }
      `,
      "app/routes/apps/index.tsx": `
        import { useState } from "react";

        export default function AppsIndex() {
          const [count, setCount] = useState(0);
          return (
            <>
              <h2 data-hmr>Index: before</h2>
              <button onClick={() => setCount(count + 1)}>Count: {count}</button>
            </>
          );
        }
      `,
    });
    const { cwd, port } = await dev(files, templateName);
    const edit = createEditor(cwd);

    await page.goto(`http://localhost:${port}/apps`, {
      waitUntil: "networkidle",
    });
    const message = page.locator("[data-hmr]");
    await expect(message).toHaveText("Index: before");
    const button = page.getByRole("button");
    await button.click();
    await expect(button).toHaveText("Count: 1");
    const requests: string[] = [];
    page.on("request", (request) => {
      if (
        request.resourceType() === "document" ||
        new URL(request.url()).pathname.endsWith(".rsc")
      ) {
        requests.push(request.url());
      }
    });

    await edit("app/routes/apps/index.tsx", (contents) =>
      contents.replace("Index: before", "Index: after"),
    );

    // A reload or revalidation would start in the same HMR update, before Fast
    // Refresh renders the change
    await expect(message).toHaveText("Index: after");
    await expect(button).toHaveText("Count: 1");
    expect(requests).toEqual([]);
    expect(page.errors).toEqual([]);
  });
});
