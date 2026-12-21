import {
  init as initEsModuleLexer,
  parse as esModuleLexer,
} from "es-module-lexer";
import type * as Vite from "vite";

import * as babel from "../babel";
import type { Cache } from "../cache";
import { removeExports } from "../remove-exports";
import {
  type RouteChunkExportName,
  type RouteChunkName,
  detectRouteChunks as _detectRouteChunks,
} from "../route-chunks";

const ENSURE_CLIENT_ROUTE_MODULE_CHUNK_FOR_HMR = `
import * as ___EnsureClientRouteModuleForHMR_REACT___ from "react";
export function EnsureClientRouteModuleForHMR___() { return ___EnsureClientRouteModuleForHMR_REACT___.createElement(___EnsureClientRouteModuleForHMR_REACT___.Fragment, null) }
`;

type TransformToJsResult = {
  code: string;
  map: object | string | null;
};

function createEmptySourceMap() {
  // Route entries are generated, so there's no original code behind them to
  // map back to. An empty mappings string says so explicitly, rather than
  // leaving the bundler to assume the output still lines up with the route
  // module it replaced.
  return { version: 3, names: [], sources: [], mappings: "" };
}

function generateRouteModule(
  code: string,
  map: object | string | null,
  filename: string,
) {
  const ast = babel.parse(code, {
    sourceType: "module",
  });
  const generatorOptions: Parameters<typeof babel.generate>[1] & {
    inputSourceMap: object | string | null;
  } = {
    sourceMaps: true,
    sourceFileName: filename,
    inputSourceMap: map,
  };

  return {
    ast,
    generate: () => babel.generate(ast, generatorOptions),
  };
}

function prependUnmappedCode(
  prefix: string,
  generated: ReturnType<typeof babel.generate>,
) {
  if (generated.map) {
    generated.map.mappings =
      ";".repeat(prefix.match(/\n/g)?.length ?? 0) + generated.map.mappings;
  }

  return {
    code: prefix + generated.code,
    map: generated.map,
  };
}

function appendUnmappedCode(
  generated: ReturnType<typeof prependUnmappedCode>,
  code: string,
) {
  if (!generated.code.endsWith("\n") && !code.startsWith("\n")) {
    code = "\n" + code;
  }

  if (generated.map) {
    generated.map.mappings += ";A".repeat(code.match(/\n/g)?.length ?? 0);
  }

  generated.code += code;
}

export function virtualRouteModulesPlugin({
  enforceSplitRouteModules,
  environments: { client = ["client", "ssr"], server = ["rsc"] } = {},
  getRouteIdForFile,
  isRootRouteModule,
  transformToJs,
  shouldTransform,
}: {
  enforceSplitRouteModules: () => boolean;
  environments?: {
    client?: string[];
    server?: string[];
  };
  getRouteIdForFile(filename: string): string | undefined;
  isRootRouteModule(filename: string): boolean;
  order?: "pre" | "post";
  shouldTransform?(filename: string): boolean;
  transformToJs: (
    code: string,
    filename: string,
  ) => Promise<TransformToJsResult>;
}) {
  let clientEnvironments = new Set(client);
  let serverEnvironments = new Set(server);
  let cache: Cache = new Map();

  async function createClientRouteEntry(
    id: string,
    code: string,
    isRootRouteModule: boolean,
    routeId: string,
  ) {
    let result = "";

    let routeChunks = detectRouteChunks(cache, id, code, isRootRouteModule);
    let { staticExports } = await parseRouteExports(code);

    validateRouteModuleExports(staticExports);

    let needsReactImport = false;
    for (let exportName of staticExports) {
      if (isServerRouteExport(exportName)) {
        continue;
      }

      if (
        (exportName === "clientAction" || exportName === "clientLoader") &&
        routeChunks.hasRouteChunkByExportName[
          exportName as RouteChunkExportName
        ]
      ) {
        result += `export const ${exportName} = async (...args) => import("${createId(id, "client-route-module", exportName)}").then(mod => mod.${exportName}(...args));\n`;
      } else if (exportName === "HydrateFallback") {
        needsReactImport = true;
        result += `export const ${exportName} = React.lazy(() => import("${createId(
          id,
          "client-route-module",
          routeChunks.hasRouteChunkByExportName[
            exportName as RouteChunkExportName
          ]
            ? exportName
            : "shared",
        )}").then(mod => ({ default: mod.${exportName} })));\n`;
      } else {
        result += `export { ${exportName} } from "${createId(
          id,
          "client-route-module",
          routeChunks.hasRouteChunkByExportName[
            exportName as RouteChunkExportName
          ]
            ? exportName
            : "shared",
        )}";\n`;
      }
    }

    if (needsReactImport) {
      result = `import * as React from "react";\n${result}`;
    }

    if (enforceSplitRouteModules() && !isRootRouteModule) {
      let { hasRouteChunkByExportName } = routeChunks;
      let hasClientAction = staticExports.includes("clientAction");
      let hasClientLoader = staticExports.includes("clientLoader");
      let hasClientMiddleware = staticExports.includes("clientMiddleware");
      let hasHydrateFallback = staticExports.includes("HydrateFallback");

      validateRouteChunks({
        id: routeId,
        valid: {
          clientAction:
            !hasClientAction || hasRouteChunkByExportName.clientAction,
          clientLoader:
            !hasClientLoader || hasRouteChunkByExportName.clientLoader,
          clientMiddleware:
            !hasClientMiddleware || hasRouteChunkByExportName.clientMiddleware,
          HydrateFallback:
            !hasHydrateFallback || hasRouteChunkByExportName.HydrateFallback,
        },
      });
    }

    return {
      code: '"use client";\n' + result,
      map: createEmptySourceMap(),
    };
  }

  async function createServerRouteEntry(
    id: string,
    code: string,
    isRootRouteModule: boolean,
    routeId: string,
  ) {
    let result = "";

    let routeChunks = detectRouteChunks(cache, id, code, isRootRouteModule);
    let { staticExports } = await parseRouteExports(code);

    validateRouteModuleExports(staticExports);

    let needsReactImport = false;

    for (let exportName of staticExports) {
      if (isClientRouteExport(exportName)) {
        result += `export { ${exportName} } from "${createId(
          id,
          "client-route-module",
          routeChunks.hasRouteChunkByExportName[
            exportName as RouteChunkExportName
          ]
            ? exportName
            : "shared",
        )}";\n`;
      } else if (isServerComponentExport(exportName)) {
        needsReactImport = true;
        result += `import { ${exportName} as ${exportName}WithoutCss } from "${createId(id, "server-route-module")}";\n`;
        result += `export function ${exportName}(props) {\n`;
        result += `  return React.createElement(React.Fragment, null,\n`;
        result += `    import.meta.viteRsc.loadCss(),\n`;
        result += `    React.createElement(EnsureClientRouteModuleForHMR___, null),\n`;
        result += `    React.createElement(${exportName}WithoutCss, props),\n`;
        result += `  );\n`;
        result += `}\n`;
      } else {
        result += `export { ${exportName} } from "${createId(id, "server-route-module")}";\n`;
      }
    }

    if (needsReactImport) {
      result = `import * as React from "react";
import { EnsureClientRouteModuleForHMR___ } from "${createId(id, "client-route-module", "shared")}";\n
${result}`;
    }

    if (
      isRootRouteModule &&
      !staticExports.includes("ErrorBoundary") &&
      !staticExports.includes("ServerErrorBoundary")
    ) {
      result += `export { ErrorBoundary } from "${createId(id, "client-route-module", "shared")}";\n`;
    }

    if (enforceSplitRouteModules() && !isRootRouteModule) {
      let { hasRouteChunkByExportName } = routeChunks;
      let hasClientAction = staticExports.includes("clientAction");
      let hasClientLoader = staticExports.includes("clientLoader");
      let hasClientMiddleware = staticExports.includes("clientMiddleware");
      let hasHydrateFallback = staticExports.includes("HydrateFallback");

      validateRouteChunks({
        id: routeId,
        valid: {
          clientAction:
            !hasClientAction || hasRouteChunkByExportName.clientAction,
          clientLoader:
            !hasClientLoader || hasRouteChunkByExportName.clientLoader,
          clientMiddleware:
            !hasClientMiddleware || hasRouteChunkByExportName.clientMiddleware,
          HydrateFallback:
            !hasHydrateFallback || hasRouteChunkByExportName.HydrateFallback,
        },
      });
    }

    return {
      code: result,
      map: createEmptySourceMap(),
    };
  }

  function createServerRouteModule(
    code: string,
    map: object | string | null,
    filename: string,
  ) {
    const { ast, generate } = generateRouteModule(code, map, filename);
    removeExports(ast, CLIENT_ROUTE_EXPORTS);
    return generate();
  }

  async function createClientRouteModuleChunk(
    id: string,
    code: string,
    chunk: "shared" | string,
    routeId: string,
    isRootRouteModule: boolean,
    isDevMode: boolean,
    map: object | string | null,
    filename: string,
  ) {
    let routeChunks = detectRouteChunks(cache, id, code, isRootRouteModule);

    const { ast, generate } = generateRouteModule(code, map, filename);
    const { staticExports } = await parseRouteExports(code);

    if (chunk === "shared") {
      removeExports(ast, [
        ...SERVER_ROUTE_EXPORTS,
        ...routeChunks.chunkedExports,
      ]);
    } else {
      const toRemove = new Set([...SERVER_ROUTE_EXPORTS, ...staticExports]);
      toRemove.delete(chunk);
      removeExports(ast, Array.from(toRemove));
    }

    const generated = generate();
    let result = prependUnmappedCode('"use client";\n', generated);

    if (chunk === "shared") {
      if (
        isRootRouteModule &&
        !staticExports.includes("ErrorBoundary") &&
        !staticExports.includes("ServerErrorBoundary")
      ) {
        const hasRootLayout =
          staticExports.includes("Layout") ||
          staticExports.includes("ServerLayout");
        appendUnmappedCode(
          result,
          `\nimport { createElement as __rr_createElement } from "react";\n` +
            `import { UNSAFE_RSCDefaultRootErrorBoundary } from "react-router";\n` +
            `export function ErrorBoundary() {\n` +
            `  return __rr_createElement(UNSAFE_RSCDefaultRootErrorBoundary, { hasRootLayout: ${hasRootLayout} });\n` +
            `}\n`,
        );
      }

      appendUnmappedCode(result, ENSURE_CLIENT_ROUTE_MODULE_CHUNK_FOR_HMR);
    }

    let hasAction = staticExports.includes("action");
    let hasLoader = staticExports.includes("loader");
    let hasComponent =
      staticExports.includes("default") ||
      staticExports.includes("ServerComponent");
    let hasErrorBoundary =
      staticExports.includes("ErrorBoundary") ||
      staticExports.includes("ServerErrorBoundary");

    if (isDevMode && chunk === "shared") {
      // The React plugin's Fast Refresh only accepts component exports, and
      // invalidates the module (reloading the page) when any other export
      // changes. The HMR handler below applies a route's non-component
      // exports to the router, so tell Fast Refresh to ignore them. The hook
      // is global, so wrap any existing one and match only shared chunks.
      appendUnmappedCode(
        result,
        `if (import.meta.hot && typeof window !== "undefined" && !window.__getReactRefreshIgnoredExports?.reactRouter) {
          const getIgnoredExports = window.__getReactRefreshIgnoredExports;
          window.__getReactRefreshIgnoredExports = Object.assign((args) => {
            const ignoredExports = getIgnoredExports?.(args) ?? [];
            return /[?&]client-route-module=shared(&|$)/.test(args.id)
              ? [...ignoredExports, ...${JSON.stringify(CLIENT_NON_COMPONENT_EXPORTS)}]
              : ignoredExports;
          }, { reactRouter: true });
        }\n`,
      );
    }

    if (isDevMode) {
      appendUnmappedCode(
        result,
        `export function ReactRouterHMRMeta___() {return null;};\n` +
          `Object.assign(ReactRouterHMRMeta___, {
        hasAction: ${JSON.stringify(hasAction)},
        hasComponent: ${JSON.stringify(hasComponent)},
        hasErrorBoundary: ${JSON.stringify(hasErrorBoundary)},
        hasLoader: ${JSON.stringify(hasLoader)},
        hasClientAction: ${JSON.stringify(staticExports.includes("clientAction"))},
        hasClientLoader: ${JSON.stringify(staticExports.includes("clientLoader"))},
        hasClientMiddleware: ${JSON.stringify(staticExports.includes("clientMiddleware"))},
      });\n` +
          `\nif (import.meta.hot) {\n` +
          `  import.meta.hot.accept((mod) => {
          if (typeof __reactRouterDataRouter === "object") {
            // An added client export can be in a route chunk the page hasn't
            // loaded, which HMR can't update
            if (["hasClientAction", "hasClientLoader", "hasClientMiddleware"].some(
              (key) => mod.ReactRouterHMRMeta___[key] !== ReactRouterHMRMeta___[key]
            )) {
              import.meta.hot.invalidate("Route client exports changed");
              return;
            }

            __reactRouterDataRouter._updateRoutesForHMR(new Map([[${JSON.stringify(routeId)}, {
              routeModule: mod,
              ...mod.ReactRouterHMRMeta___,
            }]]));

            if (${chunk === "shared" ? "!mod.default || " : ""}mod.clientLoader || (
              mod.ReactRouterHMRMeta___.hasClientLoader || ReactRouterHMRMeta___.hasClientLoader || ReactRouterHMRMeta___.hasLoader
            )) {
              // Call this route's loader even if its \`shouldRevalidate\` returns false
              __reactRouterDataRouter._internalRevalidateForHMR([${JSON.stringify(routeId)}]);
            }
          }
        });
      ` +
          `}\n`,
      );
    }

    return result;
  }

  return {
    name: "react-router-rsc-virtual-route-modules",
    enforce: "pre",
    async transform(_code, id) {
      const [filename, ...rest] = id.split("?");

      const routeId = getRouteIdForFile(filename);

      if (!routeId || (shouldTransform && !shouldTransform?.(filename))) {
        return;
      }

      let isClientEnvironment = clientEnvironments.has(this.environment.name);
      let isServerEnvironment = serverEnvironments.has(this.environment.name);

      if (!isClientEnvironment && !isServerEnvironment) {
        return;
      }

      // this.
      let transformed = await transformToJs(_code, filename);
      let code = transformed.code;

      let searchParams =
        rest.length > 0 ? new URLSearchParams(rest.join("?")) : null;

      let clientRouteModuleType = searchParams?.get("client-route-module");
      let isServerRouteModule = searchParams?.has("server-route-module");

      if (clientRouteModuleType) {
        return await createClientRouteModuleChunk(
          id,
          code,
          clientRouteModuleType,
          routeId,
          isRootRouteModule(filename),
          this.environment.mode === "dev",
          transformed.map,
          filename,
        );
      }

      if (isServerRouteModule) {
        return createServerRouteModule(code, transformed.map, filename);
      }

      if (isClientEnvironment) {
        return await createClientRouteEntry(
          id,
          code,
          isRootRouteModule(filename),
          routeId,
        );
      }

      return await createServerRouteEntry(
        id,
        code,
        isRootRouteModule(filename),
        routeId,
      );
    },
  } satisfies Vite.Plugin;
}

export function createClientRouteModuleForOptimizeDepsScan(code: string) {
  const ast = babel.parse(code, {
    sourceType: "module",
  });
  removeExports(ast, SERVER_ROUTE_EXPORTS);
  return babel.generate(ast);
}

function createId(
  id: string,
  type: "client-route-module",
  value: string,
): string;
function createId(id: string, type: "server-route-module"): string;
function createId(
  id: string,
  type: "client-route-module" | "server-route-module",
  value?: string,
): string {
  let [base, ...rest] = id.split("?");
  const searchParams = new URLSearchParams(rest.join("?"));
  searchParams.delete("client-route-module");
  searchParams.delete("server-route-module");
  searchParams.set(type, value || "");
  return `${base}?${searchParams.toString()}`;
}

export async function parseRouteExports(code: string) {
  await initEsModuleLexer;
  const [, exportSpecifiers] = esModuleLexer(code);
  const staticExports = exportSpecifiers.map(({ n: name }) => name);
  return {
    staticExports,
    hasClientExports: staticExports.some(isClientRouteExport),
  };
}

export const CLIENT_NON_COMPONENT_EXPORTS = [
  "clientAction",
  "clientLoader",
  "clientMiddleware",
  "handle",
  "meta",
  "links",
  "shouldRevalidate",
] as const;
const CLIENT_ROUTE_EXPORTS = [
  ...CLIENT_NON_COMPONENT_EXPORTS,
  "default",
  "ErrorBoundary",
  "HydrateFallback",
  "Layout",
] as const;
type ClientRouteExport = (typeof CLIENT_ROUTE_EXPORTS)[number];
const CLIENT_ROUTE_EXPORTS_SET = new Set(CLIENT_ROUTE_EXPORTS);
function isClientRouteExport(name: string): name is ClientRouteExport {
  return CLIENT_ROUTE_EXPORTS_SET.has(name as ClientRouteExport);
}

const SERVER_COMPONENT_EXPORTS = [
  "ServerComponent",
  "ServerLayout",
  "ServerHydrateFallback",
  "ServerErrorBoundary",
] as const;

type ServerComponentExport = (typeof SERVER_COMPONENT_EXPORTS)[number];
const SERVER_COMPONENT_EXPORTS_SET = new Set(SERVER_COMPONENT_EXPORTS);
function isServerComponentExport(name: string): name is ServerComponentExport {
  return SERVER_COMPONENT_EXPORTS_SET.has(name as ServerComponentExport);
}

const SERVER_ROUTE_EXPORTS = [
  ...SERVER_COMPONENT_EXPORTS,
  "loader",
  "action",
  "middleware",
  "headers",
] as const;
type ServerRouteExport = (typeof SERVER_ROUTE_EXPORTS)[number];
const SERVER_ROUTE_EXPORTS_SET = new Set(SERVER_ROUTE_EXPORTS);
function isServerRouteExport(name: string): name is ServerRouteExport {
  return SERVER_ROUTE_EXPORTS_SET.has(name as ServerRouteExport);
}

const CLIENT_MODULE_CHUNKS = new Set([
  "clientAction",
  "clientLoader",
  "clientMiddleware",
  "HydrateFallback",
]);

const MUTUALLY_EXCLUSIVE_ROUTE_EXPORTS = new Map([
  ["ErrorBoundary", "ServerErrorBoundary"],
  ["HydrateFallback", "ServerHydrateFallback"],
  ["Layout", "ServerLayout"],
  ["default", "ServerComponent"],
]);

function validateRouteModuleExports(toValidate: string[]) {
  let errors: [string, string][] = [];
  for (let [clientExport, serverExport] of MUTUALLY_EXCLUSIVE_ROUTE_EXPORTS) {
    if (
      toValidate.includes(clientExport) &&
      toValidate.includes(serverExport)
    ) {
      errors.push([clientExport, serverExport]);
    }
  }
  if (errors.length > 0) {
    throw new Error(
      `Invalid route module exports. The following pairs of exports are mutually exclusive and cannot be exported from the same module:\n` +
        errors
          .map(
            ([clientExport, serverExport]) =>
              `- ${clientExport} and ${serverExport}`,
          )
          .join("\n"),
    );
  }
}

type RouteChunks = ReturnType<typeof _detectRouteChunks>;

function detectRouteChunks(
  cache: Cache,
  id: string,
  code: string,
  isRootRouteModule: boolean,
): RouteChunks {
  function noRouteChunks(): RouteChunks {
    return {
      chunkedExports: [],
      hasRouteChunks: false,
      hasRouteChunkByExportName: {
        clientAction: false,
        clientLoader: false,
        clientMiddleware: false,
        HydrateFallback: false,
      },
    };
  }

  // If this is the root route, we disable chunking since the chunks would never
  // be loaded on demand during navigation. Because the root route is matched
  // for all requests, all of its chunks would always be loaded up front during
  // the initial page load. Instead of firing off multiple requests to resolve
  // the root route code, we want it to be downloaded in a single request.
  if (isRootRouteModule) {
    return noRouteChunks();
  }

  if (
    !Array.from(CLIENT_MODULE_CHUNKS).some((exportName) =>
      code.includes(exportName),
    )
  ) {
    return noRouteChunks();
  }

  let [filename] = id.split("?");

  return _detectRouteChunks(code, cache, filename);
}

function validateRouteChunks({
  id,
  valid,
}: {
  id: string;
  valid: Record<Exclude<RouteChunkName, "main">, boolean>;
}): void {
  let invalidChunks = Object.entries(valid)
    .filter(([_, isValid]) => !isValid)
    .map(([chunkName]) => chunkName);

  if (invalidChunks.length === 0) {
    return;
  }

  let plural = invalidChunks.length > 1;

  throw new Error(
    [
      `Error splitting route module: ${id}`,

      invalidChunks.map((name) => `- ${name}`).join("\n"),

      `${plural ? "These exports" : "This export"} could not be split into ${
        plural ? "their own chunks" : "its own chunk"
      } because ${
        plural ? "they share" : "it shares"
      } code with other exports. You should extract any shared code into its own module and then import it within the route module.`,
    ].join("\n\n"),
  );
}
