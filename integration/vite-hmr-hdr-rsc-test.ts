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

    // switch from server-first to client route
    const waitPromise = page.waitForLoadState("load");
    await edit("app/routes/hmr/route.tsx", (contents) =>
      contents
        .replace(
          "export function ServerComponent",
          "export default function ClientComponent",
        )
        .replace("HMR updated: 2", "Client Route HMR: 0"),
    );
    await waitPromise;
    // await page.waitForLoadState("networkidle");
    await expect(page.locator("#index [data-mounted]")).toHaveText(
      "Mounted: yes",
    );
    await expect(hmrStatus).toHaveText("Client Route HMR: 0");
  });

  // Edits that land in the same tick produce a burst of `rsc:update` events, each
  // of which revalidates the router. The sequential steps in "vite dev" can't
  // cover that, and a dependency edited together with its importer (the HDR
  // chain below) has to end up with every module on the latest value.
  test("applies edits that land at the same time", async ({ page, dev }) => {
    let files: Files = async ({ port }) => ({
      "vite.config.js": await viteConfig.basic({ port, templateName }),
      "app/indirect-hdr-dep.ts": `export const indirect = "indirect 0"`,
      "app/direct-hdr-dep.ts": `
        import { indirect } from "./indirect-hdr-dep"
        export const direct = "direct 0 & " + indirect
      `,
      "app/imported-server-component.tsx": `
        export function ImportedServerComponent() {
          return <p data-imported-server-component>Imported Server Component HMR: 0</p>;
        }
      `,
      "app/imported-client-component.tsx": `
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
      "app/routes/hmr/route.tsx": `
        import { direct } from "../../direct-hdr-dep";
        import { ImportedServerComponent } from "../../imported-server-component";
        import { ImportedClientComponent } from "../../imported-client-component";

        export const loader = () => ({ message: "HDR updated: " + direct });

        export function ServerComponent({ loaderData }: { loaderData: { message: string } }) {
          return (
            <div id="index">
              <input />
              <p data-hmr>HMR updated: 0</p>
              <p data-hdr>{loaderData.message}</p>
              <ImportedServerComponent />
              <ImportedClientComponent />
            </div>
          );
        }
      `,
    });
    let { cwd, port } = await dev(files, templateName);
    let edit = createEditor(cwd);

    await page.goto(`http://localhost:${port}/hmr`, {
      waitUntil: "networkidle",
    });
    let hmrStatus = page.locator("#index [data-hmr]");
    let hdrStatus = page.locator("#index [data-hdr]");
    let serverComponent = page.locator(
      "#index [data-imported-server-component]",
    );
    let clientComponent = page.locator(
      "#index [data-imported-client-component]",
    );
    let clientButton = page.locator(
      "#index [data-imported-client-component-button]",
    );
    let input = page.locator("#index input");

    // setup: initial render, hydration, and browser state
    await expect(hdrStatus).toHaveText("HDR updated: direct 0 & indirect 0");
    await clientButton.click();
    await expect(clientButton).toHaveText("Count: 1");
    await input.fill("stateful");
    expect(page.errors).toEqual([]);

    // route HMR + server component HMR + client component HMR + HDR for a
    // direct and an indirect dependency, all at once
    await Promise.all([
      edit("app/routes/hmr/route.tsx", (contents) =>
        contents
          .replace("HMR updated: 0", "HMR updated: 1")
          .replace("HDR updated: ", "HDR updated: route & "),
      ),
      edit("app/imported-server-component.tsx", (contents) =>
        contents.replace(
          "Imported Server Component HMR: 0",
          "Imported Server Component HMR: 1",
        ),
      ),
      edit("app/imported-client-component.tsx", (contents) =>
        contents.replace(
          "Imported Client Component HMR: 0",
          "Imported Client Component HMR: 1",
        ),
      ),
      edit("app/direct-hdr-dep.ts", (contents) =>
        contents.replace("direct 0 &", "direct 1 &"),
      ),
      edit("app/indirect-hdr-dep.ts", (contents) =>
        contents.replace("indirect 0", "indirect 1"),
      ),
    ]);
    await page.waitForLoadState("networkidle");
    await expect(hmrStatus).toHaveText("HMR updated: 1");
    await expect(serverComponent).toHaveText(
      "Imported Server Component HMR: 1",
    );
    await expect(clientComponent).toHaveText(
      "Imported Client Component HMR: 1",
    );
    await expect(clientButton).toBeVisible();
    await expect(hdrStatus).toHaveText(
      "HDR updated: route & direct 1 & indirect 1",
    );
    await expect(input).toHaveValue("stateful");
    expect(page.errors).toEqual([]);
  });

  test("reloads when a route adds a client export", async ({ page, dev }) => {
    const files: Files = async ({ port }) => ({
      "vite.config.js": await viteConfig.basic({ port, templateName }),
      "app/routes.ts": `
        import { index } from "@react-router/dev/routes";

        export default [index("./routes/index.tsx")];
      `,
      "app/routes/index.tsx": `
        import { Link } from "react-router";

        export default function Index({ loaderData }) {
          return (
            <>
              <p data-loader>{loaderData ?? "none"}</p>
              <Link to="?again">Again</Link>
            </>
          );
        }
      `,
    });
    const { cwd, port } = await dev(files, templateName);
    const edit = createEditor(cwd);
    const documentRequests: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "document") {
        documentRequests.push(request.url());
      }
    });

    await page.goto(`http://localhost:${port}/`, {
      waitUntil: "networkidle",
    });
    const loaderData = page.locator("[data-loader]");
    await expect(loaderData).toHaveText("none");

    // The `clientLoader` chunk was never loaded, so it can't be hot updated
    const reloaded = page.waitForEvent("load");
    await edit("app/routes/index.tsx", (contents) =>
      contents.replace(
        "export default",
        `export function clientLoader() {
          return "clientLoader";
        }

        export default`,
      ),
    );
    await reloaded;
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: "Again" }).click();
    await expect(loaderData).toHaveText("clientLoader");
    expect(documentRequests).toHaveLength(2);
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

  test("Fast Refreshes a route whose shouldRevalidate returns false", async ({
    page,
    dev,
  }) => {
    const files: Files = async ({ port }) => ({
      "vite.config.js": await viteConfig.basic({ port, templateName }),
      "app/routes.ts": `
        import { route } from "@react-router/dev/routes";

        export default [route("example", "./routes/example.tsx")];
      `,
      "app/routes/example.tsx": `
        import { Link } from "react-router";

        export function loader() {
          // HMR reevaluates this module, so count on \`globalThis\`
          globalThis.loaderCalls = (globalThis.loaderCalls ?? 0) + 1;
          return { calls: globalThis.loaderCalls, message: "HDR: 0" };
        }

        export function shouldRevalidate() {
          console.log("shouldRevalidate: 0");
          return false;
        }

        export function ServerComponent({ loaderData }) {
          return (
            <>
              <h1>HMR: 0</h1>
              <p data-hdr>{loaderData.message}</p>
              <p data-loader-calls>{loaderData.calls}</p>
              <input />
              <Link to="?again">Again</Link>
            </>
          );
        }
      `,
    });
    const { cwd, port } = await dev(files, templateName);
    const edit = createEditor(cwd);
    const documentRequests: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "document") {
        documentRequests.push(request.url());
      }
    });

    await page.goto(`http://localhost:${port}/example`, {
      waitUntil: "networkidle",
    });
    const input = page.locator("input");
    await input.fill("stateful");

    // The edited route's loader runs despite `shouldRevalidate`
    await edit("app/routes/example.tsx", (contents) =>
      contents
        .replace("HMR: 0", "HMR: 1")
        .replace("HDR: 0", "HDR: 1")
        .replace("shouldRevalidate: 0", "shouldRevalidate: 1"),
    );
    await expect(page.getByRole("heading")).toHaveText("HMR: 1");
    await expect(page.locator("[data-hdr]")).toHaveText("HDR: 1");
    await expect(input).toHaveValue("stateful");

    // Later navigations use the edited `shouldRevalidate`
    await page.waitForLoadState("networkidle");
    const loaderCalls = page.locator("[data-loader-calls]");
    const loaderCallsAfterEdit = await loaderCalls.textContent();
    const calledShouldRevalidate = page.waitForEvent(
      "console",
      (message) => message.text() === "shouldRevalidate: 1",
    );
    await page.getByRole("link", { name: "Again" }).click();
    await calledShouldRevalidate;
    await expect(page).toHaveURL(/\?again$/);
    await expect(loaderCalls).toHaveText(loaderCallsAfterEdit!);
    await expect(input).toHaveValue("stateful");
    expect(documentRequests).toHaveLength(1);
    expect(page.errors).toEqual([]);
  });

  test("Fast Refreshes a route's handle, meta, links and clientLoader", async ({
    page,
    dev,
  }) => {
    const files: Files = async ({ port }) => ({
      "vite.config.js": await viteConfig.basic({ port, templateName }),
      "app/routes.ts": `
        import { route } from "@react-router/dev/routes";

        export default [route("example", "./routes/example.tsx")];
      `,
      "app/routes/route-info.tsx": `
        "use client";

        import { useMatches } from "react-router";

        export function RouteInfo() {
          const match = useMatches().find((match) => match.id === "routes/example");
          return (
            <>
              <p data-handle>{match.handle.message}</p>
              <p data-client-loader>{match.loaderData.message ?? "clientLoader: none"}</p>
            </>
          );
        }
      `,
      "app/routes/example.tsx": `
        import { RouteInfo } from "./route-info";

        export function loader() {
          return {};
        }

        // Sharing code with the other exports keeps \`clientLoader\` out of
        // its own chunk
        const version = 0;

        export async function clientLoader({ serverLoader }) {
          return { ...(await serverLoader()), message: "clientLoader: " + version };
        }

        export const handle = { message: "handle: " + version };

        export const meta = () => [{ title: "meta: " + version }];

        export const links = () => [{ rel: "icon", href: "/links-" + version + ".ico" }];

        export function ServerComponent() {
          return (
            <>
              <RouteInfo />
              <input />
            </>
          );
        }
      `,
    });
    const { cwd, port } = await dev(files, templateName);
    const edit = createEditor(cwd);
    const documentRequests: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "document") {
        documentRequests.push(request.url());
      }
    });

    await page.goto(`http://localhost:${port}/example`, {
      waitUntil: "networkidle",
    });
    const handle = page.locator("[data-handle]");
    const clientLoader = page.locator("[data-client-loader]");
    const icon = page.locator('link[rel="icon"]');
    const input = page.locator("input");
    await expect(page).toHaveTitle("meta: 0");
    await expect(icon).toHaveAttribute("href", "/links-0.ico");
    await expect(handle).toHaveText("handle: 0");
    await expect(clientLoader).toHaveText("clientLoader: none");
    await input.fill("stateful");

    await edit("app/routes/example.tsx", (contents) =>
      contents.replace("const version = 0;", "const version = 1;"),
    );
    await expect(clientLoader).toHaveText("clientLoader: 1");
    await expect(page).toHaveTitle("meta: 1");
    await expect(icon).toHaveAttribute("href", "/links-1.ico");
    await expect(handle).toHaveText("handle: 1");
    await expect(input).toHaveValue("stateful");
    expect(documentRequests).toHaveLength(1);
    expect(page.errors).toEqual([]);
  });
});
