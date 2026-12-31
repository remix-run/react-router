import * as path from "node:path";
import type { Manifest, ModuleNode, ViteDevServer } from "vite";

import {
  getStylesForPathname,
  isCssUrlWithoutSideEffects,
  resolveDependantChunks,
} from "../vite/styles";

describe("isCssUrlWithoutSideEffects", () => {
  it("returns true for query parameters that result in an exported value with no side effects", () => {
    let urls = [
      "my/file.css?inline",
      "my/file.css?inline-css",
      "my/file.css?inline&raw",
      "my/file.css?raw",
      "my/file.css?raw&url",
      "my/file.css?url",
      "my/file.css?url&something=else",
      "my/file.css?something=else&url",
      "my/file.css?url&raw",

      // other parameters mixed in
      "my/file.css?inline&something=else",
      "my/file.css?something=else&inline",
      "my/file.css?inline&raw&something=else",
      "my/file.css?something=else&inline&raw",
      "my/file.css?raw&something=else&url",
      "my/file.css?something=else&raw&url",
      "my/file.css?url&something=else&raw",
      "my/file.css?url&raw&something=else",
      "my/file.css?something=else&url&raw",
    ];

    for (let url of urls) {
      expect(isCssUrlWithoutSideEffects(url)).toBe(true);
    }
  });

  it("returns false for other query parameters or no parameters", () => {
    let urls = [
      "my/file.css",
      "my/file.css?foo",
      "my/file.css?foo=bar",
      "my/file.css?foo&bar",
      "my/file.css?inlinex",
      "my/file.css?rawx",
      "my/file.css?urlx",

      // values other than blank since Vite doesn't match these
      "my/file.css?inline=foo",
      "my/file.css?inline-css=foo",
      "my/file.css?raw=foo",
      "my/file.css?url=foo",

      // explicitly blank values since Vite doesn't match these
      "my/file.css?inline=",
      "my/file.css?inline-css=",
      "my/file.css?raw=",
      "my/file.css?url=",
    ];

    for (let url of urls) {
      expect(isCssUrlWithoutSideEffects(url)).toBe(false);
    }
  });
});

describe("getStylesForPathname", () => {
  function createMockServer(
    modules: Record<
      string,
      {
        url: string;
        file: string;
        deps?: string[];
        importedUrls?: string[];
        delayMs?: number;
      }
    >,
  ) {
    let nodes = new Map<string, ModuleNode>();
    let nodesByUrl = new Map<string, ModuleNode>();

    for (let [id, def] of Object.entries(modules)) {
      let node = {
        id,
        url: def.url,
        file: def.file,
        importedModules: new Set<ModuleNode>(),
        ssrTransformResult: def.deps
          ? { code: "", map: null, deps: def.deps, dynamicDeps: [] }
          : null,
      } as unknown as ModuleNode;
      nodes.set(id, node);
      nodesByUrl.set(def.url, node);
    }

    for (let [id, def] of Object.entries(modules)) {
      let node = nodes.get(id)!;
      for (let importedUrl of def.importedUrls ?? []) {
        let target = nodesByUrl.get(importedUrl);
        if (target) {
          node.importedModules.add(target);
        }
      }
    }

    let viteDevServer = {
      moduleGraph: {
        getModuleById: (id: string) => nodes.get(id),
      },
      environments: {
        ssr: {
          moduleGraph: {
            getModuleByUrl: async (url: string) => {
              let node = nodesByUrl.get(url);
              let delayMs = node?.id ? modules[node.id]?.delayMs : undefined;
              if (delayMs) {
                await new Promise((resolve) => setTimeout(resolve, delayMs));
              }
              return node;
            },
          },
        },
      },
    } as unknown as ViteDevServer;

    return viteDevServer;
  }

  it("preserves deterministic depth-first import order even when deeper branches resolve slower", async () => {
    let rootDirectory = path.resolve("test-app");
    let appDirectory = path.join(rootDirectory, "app");
    let norm = (p: string) => p.replace(/\\/g, "/");

    let entryClientPath = norm(path.join(appDirectory, "entry.client.tsx"));
    let rootPath = norm(path.join(appDirectory, "root.tsx"));
    let buttonPath = norm(path.join(appDirectory, "components", "Button.tsx"));
    let wrapperPath = norm(
      path.join(appDirectory, "components", "Wrapper.tsx"),
    );
    let buttonCssPath = norm(
      path.join(appDirectory, "components", "button.css"),
    );
    let rootCssPath = norm(path.join(appDirectory, "root.css"));

    let viteDevServer = createMockServer({
      [entryClientPath]: {
        url: "/app/entry.client.tsx",
        file: entryClientPath,
        deps: [],
      },
      [rootPath]: {
        url: "/app/root.tsx",
        file: rootPath,
        deps: ["/app/components/Button.tsx", "/app/root.css"],
      },
      [buttonPath]: {
        url: "/app/components/Button.tsx",
        file: buttonPath,
        deps: ["/app/components/Wrapper.tsx"],
        delayMs: 10,
      },
      [wrapperPath]: {
        url: "/app/components/Wrapper.tsx",
        file: wrapperPath,
        deps: ["/app/components/button.css"],
      },
      [buttonCssPath]: {
        url: "/app/components/button.css",
        file: buttonCssPath,
        deps: [],
      },
      [rootCssPath]: {
        url: "/app/root.css",
        file: rootCssPath,
        deps: [],
      },
    });

    let cssContents: Record<string, string> = {
      "/app/components/button.css": ".btn { color: red; }",
      "/app/root.css": ".btn { color: blue; }",
    };

    let css = await getStylesForPathname({
      viteDevServer,
      rootDirectory,
      reactRouterConfig: {
        appDirectory,
        basename: "/",
        routes: {
          root: { id: "root", path: "", file: "root.tsx" },
        },
      },
      entryClientFilePath: entryClientPath,
      loadCssContents: async (_server, dep) => cssContents[dep.url],
      pathname: "/",
    });

    expect(css).toBeDefined();
    expect(css!.indexOf("/app/components/button.css")).toBeLessThan(
      css!.indexOf("/app/root.css"),
    );
  });

  it("orders imported CSS dependencies before the importing CSS module", async () => {
    let rootDirectory = path.resolve("test-app");
    let appDirectory = path.join(rootDirectory, "app");
    let norm = (p: string) => p.replace(/\\/g, "/");

    let entryClientPath = norm(path.join(appDirectory, "entry.client.tsx"));
    let rootPath = norm(path.join(appDirectory, "root.tsx"));
    let baseCssPath = norm(path.join(appDirectory, "base.css"));
    let routeCssPath = norm(path.join(appDirectory, "route.css"));

    let viteDevServer = createMockServer({
      [entryClientPath]: {
        url: "/app/entry.client.tsx",
        file: entryClientPath,
        importedUrls: [],
      },
      [rootPath]: {
        url: "/app/root.tsx",
        file: rootPath,
        importedUrls: ["/app/route.css"],
      },
      [routeCssPath]: {
        url: "/app/route.css",
        file: routeCssPath,
        importedUrls: ["/app/base.css"],
      },
      [baseCssPath]: {
        url: "/app/base.css",
        file: baseCssPath,
        importedUrls: [],
      },
    });

    let cssContents: Record<string, string> = {
      "/app/base.css": ".btn { color: red; }",
      "/app/route.css": ".btn { color: blue; }",
    };

    let css = await getStylesForPathname({
      viteDevServer,
      rootDirectory,
      reactRouterConfig: {
        appDirectory,
        basename: "/",
        routes: {
          root: { id: "root", path: "", file: "root.tsx" },
        },
      },
      entryClientFilePath: entryClientPath,
      loadCssContents: async (_server, dep) => cssContents[dep.url],
      pathname: "/",
    });

    expect(css).toBeDefined();
    expect(css!.indexOf("/app/base.css")).toBeLessThan(
      css!.indexOf("/app/route.css"),
    );
  });

  it("deduplicates shared diamond CSS dependencies in first-import order", async () => {
    let rootDirectory = path.resolve("test-app");
    let appDirectory = path.join(rootDirectory, "app");
    let norm = (p: string) => p.replace(/\\/g, "/");

    let entryClientPath = norm(path.join(appDirectory, "entry.client.tsx"));
    let rootPath = norm(path.join(appDirectory, "root.tsx"));
    let firstPath = norm(path.join(appDirectory, "First.tsx"));
    let secondPath = norm(path.join(appDirectory, "Second.tsx"));
    let sharedCssPath = norm(path.join(appDirectory, "shared.css"));
    let firstCssPath = norm(path.join(appDirectory, "first.css"));
    let secondCssPath = norm(path.join(appDirectory, "second.css"));

    let viteDevServer = createMockServer({
      [entryClientPath]: {
        url: "/app/entry.client.tsx",
        file: entryClientPath,
        deps: [],
      },
      [rootPath]: {
        url: "/app/root.tsx",
        file: rootPath,
        deps: ["/app/First.tsx", "/app/Second.tsx"],
      },
      [firstPath]: {
        url: "/app/First.tsx",
        file: firstPath,
        deps: ["/app/shared.css", "/app/first.css"],
        delayMs: 10,
      },
      [secondPath]: {
        url: "/app/Second.tsx",
        file: secondPath,
        deps: ["/app/shared.css", "/app/second.css"],
      },
      [sharedCssPath]: {
        url: "/app/shared.css",
        file: sharedCssPath,
        deps: [],
      },
      [firstCssPath]: {
        url: "/app/first.css",
        file: firstCssPath,
        deps: [],
      },
      [secondCssPath]: {
        url: "/app/second.css",
        file: secondCssPath,
        deps: [],
      },
    });

    let cssContents: Record<string, string> = {
      "/app/shared.css": ".shared {}",
      "/app/first.css": ".first {}",
      "/app/second.css": ".second {}",
    };

    let css = await getStylesForPathname({
      viteDevServer,
      rootDirectory,
      reactRouterConfig: {
        appDirectory,
        basename: "/",
        routes: {
          root: { id: "root", path: "", file: "root.tsx" },
        },
      },
      entryClientFilePath: entryClientPath,
      loadCssContents: async (_server, dep) => cssContents[dep.url],
      pathname: "/",
    });

    expect(css).toBeDefined();
    let sharedIdx = css!.indexOf("/app/shared.css");
    let firstIdx = css!.indexOf("/app/first.css");
    let secondIdx = css!.indexOf("/app/second.css");
    expect(sharedIdx).toBeLessThan(firstIdx);
    expect(firstIdx).toBeLessThan(secondIdx);
  });
});

describe("resolveDependantChunks", () => {
  it("orders imported dependency chunks before the entry chunk so route CSS overrides shared CSS", () => {
    let manifest: Manifest = {
      "app/routes/home.tsx": {
        file: "assets/home.js",
        isEntry: true,
        imports: ["_shared.js"],
        css: ["assets/home.css"],
      },
      "_shared.js": {
        file: "assets/shared.js",
        imports: ["_base.js"],
        css: ["assets/shared.css"],
      },
      "_base.js": {
        file: "assets/base.js",
        css: ["assets/base.css"],
      },
    };

    let chunks = resolveDependantChunks(manifest, [
      manifest["app/routes/home.tsx"],
    ]);
    let cssOrder = chunks.flatMap((chunk) => chunk.css ?? []);

    expect(cssOrder).toEqual([
      "assets/base.css",
      "assets/shared.css",
      "assets/home.css",
    ]);
  });

  it("orders client entry CSS and shared dependencies before root route CSS", () => {
    let manifest: Manifest = {
      "app/entry.client.tsx": {
        file: "assets/entry.client.js",
        isEntry: true,
        imports: ["_shared.js"],
        css: ["assets/entry.client.css"],
      },
      "app/root.tsx": {
        file: "assets/root.js",
        isEntry: true,
        imports: ["_shared.js"],
        css: ["assets/root.css"],
      },
      "_shared.js": {
        file: "assets/shared.js",
        css: ["assets/shared.css"],
      },
    };

    let chunks = resolveDependantChunks(manifest, [
      manifest["app/entry.client.tsx"],
      manifest["app/root.tsx"],
    ]);
    let cssOrder = chunks.flatMap((chunk) => chunk.css ?? []);

    expect(cssOrder).toEqual([
      "assets/shared.css",
      "assets/entry.client.css",
      "assets/root.css",
    ]);
  });

  it("handles cyclic chunk imports without infinite recursion", () => {
    let manifest: Manifest = {
      "chunk-a.js": {
        file: "assets/a.js",
        imports: ["chunk-b.js"],
        css: ["assets/a.css"],
      },
      "chunk-b.js": {
        file: "assets/b.js",
        imports: ["chunk-a.js"],
        css: ["assets/b.css"],
      },
    };

    let chunks = resolveDependantChunks(manifest, [manifest["chunk-a.js"]]);
    let cssOrder = chunks.flatMap((chunk) => chunk.css ?? []);

    expect(cssOrder).toEqual(["assets/b.css", "assets/a.css"]);
  });
});
