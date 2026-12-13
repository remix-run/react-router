import fs from "node:fs";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import * as ViteRunner from "../vite/vite-runner";
import type * as Vite from "vite";
import Path from "pathe";
import chokidar, {
  type FSWatcher,
  type EmitArgs as ChokidarEmitArgs,
} from "chokidar";
import {
  readPackageJSON,
  sortPackage,
  updatePackage,
  type PackageJson,
} from "pkg-types";
import colors from "picocolors";
import pick from "lodash/pick.js";
import omit from "lodash/omit.js";
import cloneDeep from "lodash/cloneDeep.js";
import isEqual from "lodash/isEqual.js";

const nodeRequire = createRequire(import.meta.url);

import {
  type RouteManifest,
  type RouteManifestEntry,
  type RouteConfigEntry,
  setAppDirectory,
  validateRouteConfig,
  configRoutesToRouteManifest,
} from "./routes";
import { detectPackageManager } from "../cli/detectPackageManager";

const excludedConfigPresetKeys = ["presets"] as const satisfies ReadonlyArray<
  keyof ReactRouterConfig
>;

type ExcludedConfigPresetKey = (typeof excludedConfigPresetKeys)[number];

type ConfigPreset = Omit<ReactRouterConfig, ExcludedConfigPresetKey>;

export type Preset = {
  name: string;
  reactRouterConfig?: (args: {
    reactRouterUserConfig: ReactRouterConfig;
  }) => ConfigPreset | Promise<ConfigPreset>;
  reactRouterConfigResolved?: (args: {
    reactRouterConfig: ResolvedReactRouterConfig;
  }) => void | Promise<void>;
};

// Only expose a subset of route properties to the "serverBundles" function
const branchRouteProperties = [
  "id",
  "path",
  "file",
  "index",
] as const satisfies ReadonlyArray<keyof RouteManifestEntry>;
type BranchRoute = Pick<
  RouteManifestEntry,
  (typeof branchRouteProperties)[number]
>;

export const configRouteToBranchRoute = (
  configRoute: RouteManifestEntry,
): BranchRoute => pick(configRoute, branchRouteProperties);

export type ServerBundlesFunction = (args: {
  branch: BranchRoute[];
}) => string | Promise<string>;

type BaseBuildManifest = {
  routes: RouteManifest;
};

type DefaultBuildManifest = BaseBuildManifest & {
  serverBundles?: never;
  routeIdToServerBundleId?: never;
};

type ServerBundlesBuildManifest = BaseBuildManifest & {
  serverBundles: {
    [serverBundleId: string]: {
      id: string;
      file: string;
    };
  };
  routeIdToServerBundleId: Record<string, string>;
};

type ServerModuleFormat = "esm" | "cjs";

type ValidateConfigFunction = (config: ReactRouterConfig) => string | void;

interface FutureConfig {
  unstable_customRouteDiscovery: boolean;
  unstable_enableNodeReadableStream: boolean;
  unstable_optimizeDeps: boolean;
}

type SplitRouteModulesOption = boolean | "enforce";

export type BuildManifest = DefaultBuildManifest | ServerBundlesBuildManifest;

type BuildEndHook = (args: {
  buildManifest: BuildManifest | undefined;
  reactRouterConfig: ResolvedReactRouterConfig;
  viteConfig: Vite.ResolvedConfig;
}) => void | Promise<void>;

export type PrerenderPaths =
  | boolean
  | Array<string>
  | ((args: {
      getStaticPaths: () => string[];
    }) => Array<string> | Promise<Array<string>>);

/**
 * Config to be exported via the default export from `react-router.config.ts`.
 */
export type ReactRouterConfig = {
  /**
   * The path to the `app` directory, relative to the root directory. Defaults
   * to `"app"`.
   */
  appDirectory?: string;

  /**
   * The output format of the server build. Defaults to "esm".
   */
  serverModuleFormat?: ServerModuleFormat;

  /**
   * Enabled future flags
   */
  future?: [keyof FutureConfig] extends [never]
    ? // Partial<FutureConfig> doesn't work when it's empty so just prevent any keys
      { [key: string]: never }
    : Partial<FutureConfig>;

  /**
   * Automatically split route modules into multiple chunks when possible.
   *
   * This can be set to `false` to keep route modules in a single chunk, or
   * `"enforce"` to require all routes to be splittable.
   *
   * Defaults to `true`.
   */
  splitRouteModules?: SplitRouteModulesOption;

  /**
   * The React Router app basename.  Defaults to `"/"`.
   */
  basename?: string;
  /**
   * The path to the build directory, relative to the project. Defaults to
   * `"build"`.
   */
  buildDirectory?: string;
  /**
   * A function that is called after the full React Router build is complete.
   */
  buildEnd?: BuildEndHook;
  /**
   * An array of URLs to prerender to HTML files at build time.  Can also be a
   * function returning an array to dynamically generate URLs.
   *
   * `concurrency` defaults to 1, which means "no concurrency" - fully serial execution.
   * Setting it to a value more than 1 enables concurrent prerendering.
   * Setting it to a value higher than one can increase the speed of the build,
   * but may consume more resources, and send more concurrent requests to the
   * server/CMS.
   */
  prerender?:
    | PrerenderPaths
    | {
        paths: PrerenderPaths;
        concurrency?: number;
      };
  /**
   * An array of React Router plugin config presets to ease integration with
   * other platforms and tools.
   */
  presets?: Array<Preset>;
  /**
   * Control the "Lazy Route Discovery" behavior
   *
   * - `routeDiscovery.mode`: By default, this resolves to `lazy` which will
   *   lazily discover routes as the user navigates around your application.
   *   You can set this to `initial` to opt-out of this behavior and load all
   *   routes with the initial HTML document load.
   * - `routeDiscovery.manifestPath`: The path to serve the manifest file from.
   *    Only applies to `mode: "lazy"` and defaults to `/__manifest`.
   *    RSC Framework Mode instead defaults to URLs ending in `.manifest`.
   */
  routeDiscovery?:
    | {
        mode: "lazy";
        manifestPath?: string;
      }
    | {
        mode: "initial";
      };
  /**
   * The file name of the server build output. This file
   * should end in a `.js` extension and should be deployed to your server.
   * Defaults to `"index.js"`.
   */
  serverBuildFile?: string;
  /**
   * A function for assigning routes to different server bundles. This
   * function should return a server bundle ID which will be used as the
   * bundle's directory name within the server build directory.
   */
  serverBundles?: ServerBundlesFunction;
  /**
   * Control runtime server-side document rendering. Defaults to `true`.
   *
   * Set `false` to generate a static client build without a runtime server.
   * Without prerendering, this generates a root-only SPA shell. With
   * prerendering, it generates HTML and data files for selected paths plus
   * a SPA fallback for non-prerendered paths.
   *
   * Set `"unstable_api-only"` to retain a runtime server for loaders, actions,
   * and route discovery while disabling production document rendering.
   * Documents follow the same prerendering and SPA fallback behavior as
   * `ssr:false`, with runtime loaders and actions available for all routes.
   * API-only mode is unstable and is not supported in RSC Framework Mode.
   */
  ssr?: boolean | "unstable_api-only";

  /**
   * The origin to use for server requests when `ssr` is `"unstable_api-only"`.
   * This is ignored when `ssr` is `true` or `false`. Defaults to the same
   * origin that serves the client build. Applies to loader, action, and route
   * discovery requests.
   *
   * **Note:** The server origin will need to be configured appropriately for
   * Cross-Origin Request Sharing (CORS).
   */
  unstable_apiServerOrigin?: string;

  /**
   * Enable subresource integrity hashes on asset script tags. Defaults to
   * `false`.
   */
  subResourceIntegrity?: boolean;

  /**
   * An array of allowed origin hosts for action submissions to UI routes (does not apply
   * to resource routes). Supports micromatch glob patterns (`*` to match one segment,
   * `**` to match multiple).
   *
   * React Router's `Origin` header check is best-effort hardening and should not be
   * relied on as a standalone CSRF security boundary; continue using standard
   * protections such as `SameSite` session cookies.
   *
   * ```tsx
   * export default {
   *   allowedActionOrigins: [
   *     "example.com",
   *     "*.example.com", // sub.example.com
   *     "**.example.com", // sub.domain.example.com
   *   ],
   * } satisfies Config;
   * ```
   *
   * If you need to set this value at runtime, you can do in by setting the value
   * on the server build in your custom server. For example, when using `express`:
   *
   * ```ts
   * import express from "express";
   * import { createRequestHandler } from "@react-router/express";
   * import type { ServerBuild } from "react-router";
   *
   * export const app = express();
   *
   * async function getBuild() {
   *   let build: ServerBuild = await import(
   *     "virtual:react-router/server-build"
   *   );
   *   return {
   *     ...build,
   *     allowedActionOrigins:
   *       process.env.NODE_ENV === "development"
   *         ? undefined
   *         : ["staging.example.com", "www.example.com"],
   *   };
   * }
   *
   * app.use(createRequestHandler({ build: getBuild }));
   */
  allowedActionOrigins?: string[];
};

export type ResolvedReactRouterConfig = Readonly<{
  /**
   * The absolute path to the application source directory.
   */
  appDirectory: string;
  /**
   * The React Router app basename.  Defaults to `"/"`.
   */
  basename: string;
  /**
   * The absolute path to the build directory.
   */
  buildDirectory: string;
  /**
   * A function that is called after the full React Router build is complete.
   */
  buildEnd?: BuildEndHook;
  /**
   * Enabled future flags
   */
  future: FutureConfig;
  /**
   * Whether to automatically split route modules into multiple chunks when
   * possible.
   */
  splitRouteModules: SplitRouteModulesOption;
  /**
   * An array of URLs to prerender to HTML files at build time.  Can also be a
   * function returning an array to dynamically generate URLs.
   */
  prerender: ReactRouterConfig["prerender"];
  /**
   * Control the "Lazy Route Discovery" behavior
   *
   * - `routeDiscovery.mode`: By default, this resolves to `lazy` which will
   *   lazily discover routes as the user navigates around your application.
   *   You can set this to `initial` to opt-out of this behavior and load all
   *   routes with the initial HTML document load.
   * - `routeDiscovery.manifestPath`: The path to serve the manifest file from.
   *    Only applies to `mode: "lazy"` and defaults to `/__manifest`.
   *    RSC Framework Mode instead defaults to URLs ending in `.manifest`.
   */
  routeDiscovery: ReactRouterConfig["routeDiscovery"];
  /**
   * An object of all available routes, keyed by route id.
   */
  routes: RouteManifest;
  /**
   * The file name of the server build output. This file
   * should end in a `.js` extension and should be deployed to your server.
   * Defaults to `"index.js"`.
   */
  serverBuildFile: string;
  /**
   * A function for assigning routes to different server bundles. This
   * function should return a server bundle ID which will be used as the
   * bundle's directory name within the server build directory.
   */
  serverBundles?: ServerBundlesFunction;
  /**
   * The output format of the server build. Defaults to "esm".
   */
  serverModuleFormat: ServerModuleFormat;
  /**
   * Control runtime server-side document rendering. Defaults to `true`.
   *
   * Set `false` to generate a static client build without a runtime server.
   * Without prerendering, this generates a root-only SPA shell. With
   * prerendering, it generates HTML and data files for selected paths plus
   * a SPA fallback for non-prerendered paths.
   *
   * Set `"unstable_api-only"` to retain a runtime server for loaders, actions,
   * and route discovery while disabling production document rendering.
   * Documents follow the same prerendering and SPA fallback behavior as
   * `ssr:false`, with runtime loaders and actions available for all routes.
   * API-only mode is unstable and is not supported in RSC Framework Mode.
   */
  ssr: boolean | "unstable_api-only";
  /**
   * The origin to use for server requests in API-only mode.
   */
  unstable_apiServerOrigin?: string;
  /**
   * Whether to generate subresource integrity hashes for asset script tags.
   */
  subResourceIntegrity: boolean;
  /**
   * The allowed origins for actions / mutations. Does not apply to routes
   * without a component. micromatch glob patterns are supported.
   */
  allowedActionOrigins: string[] | false;
  /**
   * The resolved array of route config entries exported from `routes.ts`
   */
  unstable_routeConfig: RouteConfigEntry[];
}>;

let mergeReactRouterConfig = (
  ...configs: ReactRouterConfig[]
): ReactRouterConfig => {
  let reducer = (
    configA: ReactRouterConfig,
    configB: ReactRouterConfig,
  ): ReactRouterConfig => {
    let mergeRequired = (key: keyof ReactRouterConfig) =>
      configA[key] !== undefined && configB[key] !== undefined;

    return {
      ...configA,
      ...configB,
      ...(mergeRequired("buildEnd")
        ? {
            buildEnd: async (...args) => {
              await Promise.all([
                configA.buildEnd?.(...args),
                configB.buildEnd?.(...args),
              ]);
            },
          }
        : {}),
      ...(mergeRequired("future")
        ? {
            future: {
              ...configA.future,
              ...configB.future,
            },
          }
        : {}),
      ...(mergeRequired("presets")
        ? {
            presets: [...(configA.presets ?? []), ...(configB.presets ?? [])],
          }
        : {}),
    };
  };

  return configs.reduce(reducer, {});
};

// Inlined from https://github.com/jsdf/deep-freeze
let deepFreeze = (o: any) => {
  Object.freeze(o);
  let oIsFunction = typeof o === "function";
  let hasOwnProp = Object.prototype.hasOwnProperty;
  Object.getOwnPropertyNames(o).forEach(function (prop) {
    if (
      hasOwnProp.call(o, prop) &&
      (oIsFunction
        ? prop !== "caller" && prop !== "callee" && prop !== "arguments"
        : true) &&
      o[prop] !== null &&
      (typeof o[prop] === "object" || typeof o[prop] === "function") &&
      !Object.isFrozen(o[prop])
    ) {
      deepFreeze(o[prop]);
    }
  });
  return o;
};

type Result<T> =
  | {
      ok: true;
      value: T;
      error?: undefined;
    }
  | {
      ok: false;
      value?: undefined;
      error: string;
    };

type ConfigResult = Result<ResolvedReactRouterConfig>;

function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

function err<T>(error: string): Result<T> {
  return { ok: false, error };
}

async function resolveConfig({
  root,
  viteRunnerContext,
  reactRouterConfigFile,
  skipRoutes,
  validateConfig,
  rsc,
}: {
  root: string;
  viteRunnerContext: ViteRunner.Context;
  reactRouterConfigFile?: string;
  skipRoutes?: boolean;
  validateConfig?: ValidateConfigFunction;
  rsc?: boolean;
}): Promise<ConfigResult> {
  let reactRouterUserConfig: ReactRouterConfig = {};

  if (reactRouterConfigFile) {
    try {
      if (!fs.existsSync(reactRouterConfigFile)) {
        return err(`${reactRouterConfigFile} no longer exists`);
      }

      let configModule = await viteRunnerContext.runner.import(
        reactRouterConfigFile,
      );

      if (configModule.default === undefined) {
        return err(`${reactRouterConfigFile} must provide a default export`);
      }

      if (typeof configModule.default !== "object") {
        return err(`${reactRouterConfigFile} must export a config`);
      }

      reactRouterUserConfig = configModule.default;

      if (validateConfig) {
        const error = validateConfig(reactRouterUserConfig);
        if (error) {
          return err(error);
        }
      }
    } catch (error) {
      return err(`Error loading ${reactRouterConfigFile}: ${error}`);
    }
  }

  // Prevent mutations to the user config
  reactRouterUserConfig = deepFreeze(cloneDeep(reactRouterUserConfig));

  let presets: ReactRouterConfig[] = (
    await Promise.all(
      (reactRouterUserConfig.presets ?? []).map(async (preset) => {
        if (!preset.name) {
          throw new Error(
            "React Router presets must have a `name` property defined.",
          );
        }

        if (!preset.reactRouterConfig) {
          return null;
        }

        let configPreset: ReactRouterConfig = omit(
          await preset.reactRouterConfig({ reactRouterUserConfig }),
          excludedConfigPresetKeys,
        );

        return configPreset;
      }),
    )
  ).filter(function isNotNull<T>(value: T | null): value is T {
    return value !== null;
  });

  let defaults = {
    basename: "/",
    buildDirectory: "build",
    serverBuildFile: "index.js",
    serverModuleFormat: "esm",
    ssr: true,
  } as const satisfies Partial<ReactRouterConfig>;

  let userAndPresetConfigs = mergeReactRouterConfig(
    ...presets,
    reactRouterUserConfig,
  );

  let {
    appDirectory: userAppDirectory,
    basename,
    buildDirectory: userBuildDirectory,
    buildEnd,
    prerender,
    routeDiscovery: userRouteDiscovery,
    serverBuildFile,
    serverBundles,
    serverModuleFormat,
    ssr,
    unstable_apiServerOrigin,
  } = {
    ...defaults, // Default values should be completely overridden by user/preset config, not merged
    ...userAndPresetConfigs,
  };

  if (ssr === "unstable_api-only" && unstable_apiServerOrigin != null) {
    try {
      let url = new URL(unstable_apiServerOrigin);
      if (url.pathname !== "/" || url.search || url.hash) {
        return err(
          "The `unstable_apiServerOrigin` config must be an origin without a path, query, or hash.",
        );
      }
      unstable_apiServerOrigin = url.origin;
    } catch {
      return err(
        "The `unstable_apiServerOrigin` config must be a valid absolute URL.",
      );
    }
  } else {
    unstable_apiServerOrigin = undefined;
  }

  if (!ssr && serverBundles) {
    serverBundles = undefined;
  }

  if (prerender) {
    let isValidPrerenderPathsConfig = (p: unknown) =>
      typeof p === "boolean" || typeof p === "function" || Array.isArray(p);

    let isValidPrerenderConfig =
      isValidPrerenderPathsConfig(prerender) ||
      (typeof prerender === "object" &&
        "paths" in prerender &&
        isValidPrerenderPathsConfig(prerender.paths));

    if (!isValidPrerenderConfig) {
      return err(
        "The `prerender`/`prerender.paths` config must be a boolean, an array " +
          "of string paths, or a function returning a boolean or array of string paths.",
      );
    }

    if (typeof prerender === "object" && "unstable_concurrency" in prerender) {
      return err(
        "The `prerender.unstable_concurrency` config field has been stabilized as `prerender.concurrency`",
      );
    }

    let isValidConcurrencyConfig =
      typeof prerender != "object" ||
      !("concurrency" in prerender) ||
      (typeof prerender.concurrency === "number" &&
        Number.isInteger(prerender.concurrency) &&
        prerender.concurrency > 0);

    if (!isValidConcurrencyConfig) {
      return err(
        "The `prerender.concurrency` config must be a positive integer if specified.",
      );
    }
  }

  let routeDiscovery: ResolvedReactRouterConfig["routeDiscovery"];
  if (userRouteDiscovery == null) {
    if (ssr) {
      // RSC requests manifests from `.manifest` URLs unless the user sets a path
      routeDiscovery = rsc
        ? { mode: "lazy" }
        : { mode: "lazy", manifestPath: "/__manifest" };
    } else {
      routeDiscovery = { mode: "initial" };
    }
  } else if (userRouteDiscovery.mode === "initial") {
    routeDiscovery = userRouteDiscovery;
  } else if (userRouteDiscovery.mode === "lazy") {
    if (!ssr) {
      return err(
        'The `routeDiscovery.mode` config cannot be set to "lazy" when setting `ssr:false`',
      );
    }

    let { manifestPath } = userRouteDiscovery;
    if (manifestPath != null && !manifestPath.startsWith("/")) {
      return err(
        "The `routeDiscovery.manifestPath` config must be a root-relative " +
          'pathname beginning with a slash (i.e., "/__manifest")',
      );
    }

    routeDiscovery = userRouteDiscovery;
  }

  let appDirectory = Path.resolve(root, userAppDirectory || "app");
  let buildDirectory = Path.resolve(root, userBuildDirectory);

  let rootRouteFile = findEntry(appDirectory, "root", { absolute: true });
  if (!rootRouteFile) {
    let rootRouteDisplayPath = Path.relative(
      root,
      Path.join(appDirectory, "root.tsx"),
    );
    return err(
      `Could not find a root route module in the app directory as "${rootRouteDisplayPath}"`,
    );
  }

  let routes: RouteManifest;
  let routeConfig: RouteConfigEntry[] = [];

  if (skipRoutes) {
    routes = {};
  } else {
    let routeConfigFile = findEntry(appDirectory, "routes");

    try {
      if (!routeConfigFile) {
        let routeConfigDisplayPath = Path.relative(
          root,
          Path.join(appDirectory, "routes.ts"),
        );
        return err(
          `Route config file not found at "${routeConfigDisplayPath}".`,
        );
      }

      setAppDirectory(appDirectory);
      let routeConfigExport = (
        await viteRunnerContext.runner.import(
          Path.join(appDirectory, routeConfigFile),
        )
      ).default;
      let result = validateRouteConfig({
        routeConfigFile,
        routeConfig: await routeConfigExport,
      });

      if (!result.valid) {
        return err(result.message);
      }

      // Nest the route config under the resolved root route
      routeConfig = [
        {
          id: "root",
          path: "",
          file: Path.relative(appDirectory, rootRouteFile),
          children: result.routeConfig,
        },
      ];

      routes = configRoutesToRouteManifest(appDirectory, routeConfig);
    } catch (error: any) {
      return err(
        [
          colors.red(`Route config in "${routeConfigFile}" is invalid.`),
          "",
          error.loc?.file && error.loc?.column && error.frame
            ? [
                Path.relative(appDirectory, error.loc.file) +
                  ":" +
                  error.loc.line +
                  ":" +
                  error.loc.column,
                error.frame.trim?.(),
              ]
            : error.stack,
        ]
          .flat()
          .join("\n"),
      );
    }
  }

  // Check for renamed flags and provide helpful error messages
  let futureConfig = userAndPresetConfigs.future;
  if (futureConfig) {
    if (
      "unstable_splitRouteModules" in futureConfig ||
      "v8_splitRouteModules" in futureConfig
    ) {
      return err(
        "The `future.v8_splitRouteModules` flag has been moved to a top-level `config.splitRouteModules` field (default `true`)",
      );
    }
    if (
      "unstable_viteEnvironmentApi" in futureConfig ||
      "v8_viteEnvironmentApi" in futureConfig
    ) {
      return err(
        "The `future.v8_viteEnvironmentApi` flag has been removed because Vite Environment API usage is now always enabled",
      );
    }
    if (
      "unstable_passThroughRequests" in futureConfig ||
      "v8_passThroughRequests" in futureConfig
    ) {
      return err(
        "The `future.v8_passThroughRequests` flag has been removed because pass-through requests are now the default behavior",
      );
    }
    if (
      "unstable_middleware" in futureConfig ||
      "v8_middleware" in futureConfig
    ) {
      return err(
        "The `future.v8_middleware` flag has been removed because middleware is now always enabled",
      );
    }
    if (
      "unstable_trailingSlashAwareDataRequests" in futureConfig ||
      "v8_trailingSlashAwareDataRequests" in futureConfig
    ) {
      return err(
        "The `future.v8_trailingSlashAwareDataRequests` flag has been removed because trailing slash-aware data requests are now the default behavior",
      );
    }
    if ("unstable_subResourceIntegrity" in futureConfig) {
      return err(
        "The `future.unstable_subResourceIntegrity` flag has been stabilized and moved to a top-level `config.subResourceIntegrity` field",
      );
    }
  }

  let future: FutureConfig = {
    unstable_customRouteDiscovery:
      userAndPresetConfigs.future?.unstable_customRouteDiscovery ?? false,
    unstable_enableNodeReadableStream:
      userAndPresetConfigs.future?.unstable_enableNodeReadableStream ?? false,
    unstable_optimizeDeps:
      userAndPresetConfigs.future?.unstable_optimizeDeps ?? false,
  };

  let allowedActionOrigins = userAndPresetConfigs.allowedActionOrigins ?? false;
  let splitRouteModules = userAndPresetConfigs.splitRouteModules ?? true;
  let subResourceIntegrity = userAndPresetConfigs.subResourceIntegrity ?? false;

  let reactRouterConfig: ResolvedReactRouterConfig = deepFreeze({
    appDirectory,
    basename,
    buildDirectory,
    buildEnd,
    future,
    prerender,
    routes,
    routeDiscovery,
    serverBuildFile,
    serverBundles,
    serverModuleFormat,
    ssr,
    unstable_apiServerOrigin,
    splitRouteModules,
    subResourceIntegrity,
    allowedActionOrigins,
    unstable_routeConfig: routeConfig,
  } satisfies ResolvedReactRouterConfig);

  for (let preset of reactRouterUserConfig.presets ?? []) {
    await preset.reactRouterConfigResolved?.({ reactRouterConfig });
  }

  return ok(reactRouterConfig);
}

type ChokidarEventName = ChokidarEmitArgs[0];

type ChangeHandler = (args: {
  result: ConfigResult;
  configCodeChanged: boolean;
  routeConfigCodeChanged: boolean;
  configChanged: boolean;
  routeConfigChanged: boolean;
  path: string;
  event: ChokidarEventName;
}) => void;

export type ConfigLoader = {
  getConfig: () => Promise<ConfigResult>;
  onChange: (handler: ChangeHandler) => () => void;
  close: () => Promise<void>;
};

export async function createConfigLoader({
  rootDirectory: root,
  watch,
  mode,
  skipRoutes,
  validateConfig,
  rsc,
  viteResolve,
}: {
  watch: boolean;
  rootDirectory?: string;
  mode: string;
  skipRoutes?: boolean;
  validateConfig?: ValidateConfigFunction;
  rsc?: boolean;
  viteResolve?: ViteRunner.ResolveConfig;
}): Promise<ConfigLoader> {
  root = Path.normalize(root ?? process.env.REACT_ROUTER_ROOT ?? process.cwd());

  let vite = await import("vite");
  let viteRunnerContext = await ViteRunner.createContext({
    root,
    mode,
    resolve: viteResolve,
    // Filter out any info level logs from Vite's module runner
    customLogger: vite.createLogger("warn", {
      prefix: "[react-router]",
    }),
  });

  let reactRouterConfigFile: string | undefined;

  let updateReactRouterConfigFile = () => {
    reactRouterConfigFile = findEntry(root, "react-router.config", {
      absolute: true,
    });
  };

  updateReactRouterConfigFile();

  let getConfig = () =>
    resolveConfig({
      root,
      viteRunnerContext,
      reactRouterConfigFile,
      skipRoutes,
      validateConfig,
      rsc,
    });

  let appDirectory: string;

  let initialConfigResult = await resolveConfig({
    root,
    viteRunnerContext,
    reactRouterConfigFile,
    skipRoutes,
    validateConfig,
    rsc,
  });

  if (!initialConfigResult.ok) {
    throw new Error(initialConfigResult.error);
  }

  appDirectory = Path.normalize(initialConfigResult.value.appDirectory);

  let currentConfig = initialConfigResult.value;

  let fsWatcher: FSWatcher | undefined;
  let changeHandlers: ChangeHandler[] = [];

  let collectExternalWatchedFiles = () => {
    let files = new Set<string>();
    let realRoot = tryRealpath(root);
    let realAppDirectory = tryRealpath(appDirectory);

    let addIfExternal = (rawPath: string) => {
      let filepath = Path.normalize(rawPath.replace(/[?#].*$/, ""));
      if (
        !Path.isAbsolute(filepath) ||
        filepath.startsWith("\0") ||
        filepath.includes("/node_modules/") ||
        !isPathOutsideDefaultWatchScope(filepath, { root, appDirectory }) ||
        !isPathOutsideDefaultWatchScope(filepath, {
          root: realRoot,
          appDirectory: realAppDirectory,
        })
      ) {
        return;
      }
      files.add(filepath);
    };

    for (let id of viteRunnerContext.environment.moduleGraph.idToModuleMap.keys()) {
      addIfExternal(id);
    }
    for (let tsconfigFile of viteRunnerContext.getTsconfigFiles()) {
      addIfExternal(tsconfigFile);
    }

    return files;
  };

  let watchedExternalFiles = collectExternalWatchedFiles();

  let syncExternalWatchedFiles = ({ prune }: { prune: boolean }) => {
    let nextFiles = collectExternalWatchedFiles();
    for (let file of nextFiles) {
      if (!watchedExternalFiles.has(file)) {
        watchedExternalFiles.add(file);
        fsWatcher?.add(file);
      }
    }
    if (prune) {
      for (let file of Array.from(watchedExternalFiles)) {
        if (!nextFiles.has(file)) {
          watchedExternalFiles.delete(file);
          fsWatcher?.unwatch(file);
        }
      }
    }
  };

  return {
    getConfig,
    onChange: (handler: ChangeHandler) => {
      if (!watch) {
        throw new Error(
          "onChange is not supported when watch mode is disabled",
        );
      }

      changeHandlers.push(handler);

      if (!fsWatcher) {
        fsWatcher = chokidar.watch(
          [root, appDirectory, ...watchedExternalFiles],
          {
            ignoreInitial: true,
            ignored: (path) =>
              isIgnoredByWatcher(path, {
                root,
                appDirectory,
                watchedFiles: watchedExternalFiles,
              }),
          },
        );

        fsWatcher.on("error", (error: unknown) => {
          let message = error instanceof Error ? error.message : String(error);
          console.warn(colors.yellow(`File watcher error: ${message}`));
        });

        fsWatcher.on("all", async (...args) => {
          let [event, rawFilepath] = args;
          let filepath = Path.normalize(rawFilepath);
          let realFilepath = tryRealpath(filepath);

          let fileAddedOrRemoved = event === "add" || event === "unlink";

          let appFileAddedOrRemoved =
            fileAddedOrRemoved &&
            filepath.startsWith(Path.normalize(appDirectory));

          let rootRelativeFilepath = Path.relative(root, filepath);

          let configFileAddedOrRemoved =
            fileAddedOrRemoved &&
            isEntryFile("react-router.config", rootRelativeFilepath);

          if (configFileAddedOrRemoved) {
            updateReactRouterConfigFile();
          }

          let tsconfigFiles = viteRunnerContext.getTsconfigFiles();
          let tsconfigFileChanged =
            tsconfigFiles.has(filepath) ||
            tsconfigFiles.has(realFilepath) ||
            (event === "add" &&
              (filepath === Path.join(root, "tsconfig.json") ||
                filepath === Path.join(root, "jsconfig.json")));

          let moduleGraphChanged =
            configFileAddedOrRemoved ||
            tsconfigFileChanged ||
            Boolean(
              viteRunnerContext.environment.moduleGraph.getModuleById(
                filepath,
              ) ??
              viteRunnerContext.environment.moduleGraph.getModuleById(
                realFilepath,
              ),
            );

          // Bail out if no relevant changes detected
          if (!moduleGraphChanged && !appFileAddedOrRemoved) {
            return;
          }

          viteRunnerContext.environment.moduleGraph.invalidateAll();
          viteRunnerContext.runner.clearCache();
          viteRunnerContext.clearTsconfigCache();

          let result = await getConfig();

          let prevAppDirectory = appDirectory;
          appDirectory = Path.normalize(
            (result.value ?? currentConfig).appDirectory,
          );

          if (appDirectory !== prevAppDirectory) {
            fsWatcher!.unwatch(prevAppDirectory);
            fsWatcher!.add(appDirectory);
          }

          syncExternalWatchedFiles({ prune: result.ok });

          let configCodeChanged =
            configFileAddedOrRemoved ||
            (reactRouterConfigFile !== undefined &&
              isEntryFileDependency(
                viteRunnerContext.environment.moduleGraph,
                reactRouterConfigFile,
                filepath,
              ));

          let routeConfigFile = !skipRoutes
            ? findEntry(appDirectory, "routes", {
                absolute: true,
              })
            : undefined;
          let routeConfigCodeChanged =
            routeConfigFile !== undefined &&
            (tsconfigFileChanged ||
              isEntryFileDependency(
                viteRunnerContext.environment.moduleGraph,
                routeConfigFile,
                filepath,
              ));

          let configChanged =
            result.ok &&
            !isEqual(omitRoutes(currentConfig), omitRoutes(result.value));

          let routeConfigChanged =
            result.ok && !isEqual(currentConfig?.routes, result.value.routes);

          for (let handler of changeHandlers) {
            handler({
              result,
              configCodeChanged,
              routeConfigCodeChanged,
              configChanged,
              routeConfigChanged,
              path: filepath,
              event,
            });
          }

          if (result.ok) {
            currentConfig = result.value;
          }
        });
      }

      return () => {
        changeHandlers = changeHandlers.filter(
          (changeHandler) => changeHandler !== handler,
        );
      };
    },
    close: async () => {
      changeHandlers = [];
      await viteRunnerContext.devServer.close();
      await fsWatcher?.close();
    },
  };
}

export async function loadConfig({
  rootDirectory,
  mode,
  skipRoutes,
  viteResolve,
}: {
  rootDirectory: string;
  mode: string;
  skipRoutes?: boolean;
  viteResolve?: ViteRunner.ResolveConfig;
}) {
  let configLoader = await createConfigLoader({
    rootDirectory,
    mode,
    skipRoutes,
    viteResolve,
    watch: false,
  });
  let config = await configLoader.getConfig();
  await configLoader.close();
  return config;
}

export async function resolveEntryFiles({
  rootDirectory,
  reactRouterConfig,
}: {
  rootDirectory: string;
  reactRouterConfig: ResolvedReactRouterConfig;
}) {
  let { appDirectory } = reactRouterConfig;

  let defaultsDirectory = Path.resolve(
    Path.dirname(nodeRequire.resolve("@react-router/dev/package.json")),
    "dist",
    "config",
    "defaults",
  );

  let userEntryClientFile = findEntry(appDirectory, "entry.client");
  let userEntryServerFile = findEntry(appDirectory, "entry.server");

  let entryServerFile: string;
  let entryClientFile = userEntryClientFile || "entry.client.tsx";

  if (userEntryServerFile) {
    entryServerFile = userEntryServerFile;
  } else {
    let packageJsonPath = findEntry(rootDirectory, "package", {
      extensions: [".json"],
      absolute: true,
      walkParents: true,
    });

    if (!packageJsonPath) {
      throw new Error(
        `Could not find package.json in ${rootDirectory} or any of its parent directories. Please add a package.json, or provide a custom entry.server.tsx/jsx file in your app directory.`,
      );
    }

    let packageJsonDirectory = Path.dirname(packageJsonPath);
    let pkgJson = await readPackageJSON(packageJsonDirectory);
    let deps = pkgJson.dependencies ?? {};

    if (reactRouterConfig.ssr && !deps["isbot"]) {
      console.log(
        "adding `isbot@5` to your package.json, you should commit this change",
      );

      await updatePackage(packageJsonPath, (pkg) => {
        pkg.dependencies ??= {};
        pkg.dependencies.isbot = "^5";
        sortPackage(pkg);
      });

      let packageManager = detectPackageManager() ?? "npm";

      execSync(`${packageManager} install`, {
        cwd: packageJsonDirectory,
        stdio: "inherit",
      });
    }

    entryServerFile =
      hasNodeDependency(deps) &&
      !reactRouterConfig.future.unstable_enableNodeReadableStream
        ? `entry.server.node.tsx`
        : `entry.server.web.tsx`;
  }

  let entryClientFilePath = userEntryClientFile
    ? Path.resolve(reactRouterConfig.appDirectory, userEntryClientFile)
    : Path.resolve(defaultsDirectory, entryClientFile);

  let entryServerFilePath = userEntryServerFile
    ? Path.resolve(reactRouterConfig.appDirectory, userEntryServerFile)
    : Path.resolve(defaultsDirectory, entryServerFile);

  return { entryClientFilePath, entryServerFilePath };
}

export async function resolveRSCEntryFiles({
  reactRouterConfig,
}: {
  reactRouterConfig: ResolvedReactRouterConfig;
}) {
  let { appDirectory } = reactRouterConfig;

  let defaultsDirectory = Path.resolve(
    Path.dirname(nodeRequire.resolve("@react-router/dev/package.json")),
    "dist",
    "config",
    "default-rsc-entries",
  );

  let userEntryClientFile = findEntry(appDirectory, "entry.client", {
    absolute: true,
  });
  let userEntryRSCFile = findEntry(appDirectory, "entry.rsc", {
    absolute: true,
  });
  let userEntrySSRFile = findEntry(appDirectory, "entry.ssr", {
    absolute: true,
  });

  let client =
    userEntryClientFile ?? Path.join(defaultsDirectory, "entry.client.tsx");
  let rsc = userEntryRSCFile ?? Path.join(defaultsDirectory, "entry.rsc.tsx");
  let ssr = userEntrySSRFile ?? Path.join(defaultsDirectory, "entry.ssr.tsx");

  return { client, rsc, ssr };
}

function omitRoutes(
  config: ResolvedReactRouterConfig,
): ResolvedReactRouterConfig {
  return {
    ...config,
    routes: {},
  };
}

const entryExts = [".js", ".jsx", ".ts", ".tsx", ".mjs", ".mts"];

export function hasNodeDependency(deps: PackageJson["dependencies"]) {
  // Match the server condition check in the Vite plugin: missing dependencies
  // imply Node for backwards compatibility.
  return (
    !deps ||
    Boolean(
      deps["@react-router/node"] ||
      deps["@react-router/express"] ||
      deps["@react-router/serve"],
    )
  );
}

function isEntryFile(entryBasename: string, filename: string) {
  return entryExts.some((ext) => filename === `${entryBasename}${ext}`);
}

function findEntry(
  dir: string,
  basename: string,
  options?: {
    absolute?: boolean;
    extensions?: string[];
    walkParents?: boolean;
  },
): string | undefined {
  let currentDir = Path.resolve(dir);
  let { root } = Path.parse(currentDir);

  while (true) {
    for (let ext of options?.extensions ?? entryExts) {
      let file = Path.resolve(currentDir, basename + ext);
      if (fs.existsSync(file)) {
        return (options?.absolute ?? false) ? file : Path.relative(dir, file);
      }
    }

    if (!options?.walkParents) {
      return undefined;
    }

    let parentDir = Path.dirname(currentDir);
    // Break out when we've reached the root directory or we're about to get
    // stuck in a loop where `path.dirname` keeps returning "/"
    if (currentDir === root || parentDir === currentDir) {
      return undefined;
    }

    currentDir = parentDir;
  }
}

function tryRealpath(filePath: string): string {
  try {
    return Path.normalize(fs.realpathSync(filePath));
  } catch {
    return Path.normalize(filePath);
  }
}

function isEntryFileDependency(
  moduleGraph: Vite.EnvironmentModuleGraph,
  entryFilepath: string,
  filepath: string,
  visited = new Set<string>(),
): boolean {
  // Ensure normalized paths
  entryFilepath = Path.normalize(entryFilepath);
  let realEntryFilepath = tryRealpath(entryFilepath);
  filepath = Path.normalize(filepath);
  let realFilepath = tryRealpath(filepath);

  if (visited.has(filepath) || visited.has(realFilepath)) {
    return false;
  }

  visited.add(filepath);
  visited.add(realFilepath);

  if (
    filepath === entryFilepath ||
    filepath === realEntryFilepath ||
    realFilepath === entryFilepath ||
    realFilepath === realEntryFilepath
  ) {
    return true;
  }

  let mod =
    moduleGraph.getModuleById(filepath) ??
    moduleGraph.getModuleById(realFilepath);

  if (!mod) {
    return false;
  }

  // Recursively check all importers to see if any of them are the entry file
  for (let importer of mod.importers) {
    if (!importer.id) {
      continue;
    }

    if (
      importer.id === entryFilepath ||
      importer.id === realEntryFilepath ||
      isEntryFileDependency(moduleGraph, entryFilepath, importer.id, visited)
    ) {
      return true;
    }
  }

  return false;
}

function isPathOutsideDefaultWatchScope(
  path: string,
  { root, appDirectory }: { root: string; appDirectory: string },
): boolean {
  let normalizedPath = Path.normalize(path);
  let dirname = Path.dirname(normalizedPath);

  return (
    !dirname.startsWith(appDirectory) &&
    // Ensure we're only watching files outside of the app directory
    // that are at the root level, not nested in subdirectories
    normalizedPath !== root && // Watch the root directory itself
    dirname !== root // Watch files at the root level
  );
}

export function isIgnoredByWatcher(
  path: string,
  {
    root,
    appDirectory,
    watchedFiles,
  }: {
    root: string;
    appDirectory: string;
    watchedFiles?: ReadonlySet<string>;
  },
): boolean {
  let normalizedPath = Path.normalize(path);
  let ignoredByPath =
    !watchedFiles?.has(normalizedPath) &&
    isPathOutsideDefaultWatchScope(normalizedPath, { root, appDirectory });

  if (ignoredByPath) {
    return true;
  }

  // Filter out non-regular files (sockets, pipes, etc.) that
  // crash `fs.watch()` on macOS with errno -102
  // https://github.com/paulmillr/chokidar/issues/1391
  try {
    let stat = fs.statSync(path, { throwIfNoEntry: false });
    if (stat && !stat.isFile() && !stat.isDirectory()) {
      return true;
    }
  } catch {
    return true;
  }

  return false;
}
