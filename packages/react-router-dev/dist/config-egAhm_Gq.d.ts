
import { i as RouteManifestEntry, n as RouteConfigEntry, r as RouteManifest } from "./routes-Kx8VZRs3.js";
import * as Vite from "vite";

//#region config/config.d.ts
declare const excludedConfigPresetKeys: readonly ["presets"];
type ExcludedConfigPresetKey = (typeof excludedConfigPresetKeys)[number];
type ConfigPreset = Omit<ReactRouterConfig, ExcludedConfigPresetKey>;
type Preset = {
  name: string;
  reactRouterConfig?: (args: {
    reactRouterUserConfig: ReactRouterConfig;
  }) => ConfigPreset | Promise<ConfigPreset>;
  reactRouterConfigResolved?: (args: {
    reactRouterConfig: ResolvedReactRouterConfig;
  }) => void | Promise<void>;
};
declare const branchRouteProperties: readonly ["id", "path", "file", "index"];
type BranchRoute = Pick<RouteManifestEntry, (typeof branchRouteProperties)[number]>;
type ServerBundlesFunction = (args: {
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
interface FutureConfig {
  unstable_customRouteDiscovery: boolean;
  unstable_enableNodeReadableStream: boolean;
  unstable_optimizeDeps: boolean;
}
type SplitRouteModulesOption = boolean | "enforce";
type BuildManifest = DefaultBuildManifest | ServerBundlesBuildManifest;
type BuildEndHook = (args: {
  buildManifest: BuildManifest | undefined;
  reactRouterConfig: ResolvedReactRouterConfig;
  viteConfig: Vite.ResolvedConfig;
}) => void | Promise<void>;
type PrerenderPaths = boolean | Array<string> | ((args: {
  getStaticPaths: () => string[];
}) => Array<string> | Promise<Array<string>>);
/**
 * Config to be exported via the default export from `react-router.config.ts`.
 */
type ReactRouterConfig = {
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
  future?: [keyof FutureConfig] extends [never] ? {
    [key: string]: never;
  } : Partial<FutureConfig>;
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
  prerender?: PrerenderPaths | {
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
   */
  routeDiscovery?: {
    mode: "lazy";
    manifestPath?: string;
  } | {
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
   * Enable React Server Functions (`"use server"`) in RSC Framework Mode.
   * Defaults to `true`.
   *
   * Set to `false` to opt out of Server Functions completely: `"use server"`
   * directives fail the build, the server reference manifest is left empty,
   * and Server Function requests are refused at runtime. Route `action`s,
   * `loader`s, Server Components, and client-only `<form action={fn}>` /
   * `useActionState` continue to work normally.
   *
   * Only supported in RSC Framework Mode.
   */
  unstable_serverFunctions?: boolean;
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
type ResolvedReactRouterConfig = Readonly<{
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
   * Whether React Server Functions (`"use server"`) are enabled in RSC Framework Mode.
   */
  unstable_serverFunctions: boolean;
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
//#endregion
export { ServerBundlesFunction as i, Preset as n, ReactRouterConfig as r, BuildManifest as t };