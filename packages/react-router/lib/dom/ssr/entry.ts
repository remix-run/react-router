import type { DiscoveryState, RouteDiscoveryRuntime } from "./route-discovery";
import type { StaticHandlerContext } from "../../router/router";

import type { EntryRoute } from "./routes";
import type { RouteModules } from "./routeModules";
import type {
  DataRouteObject,
  RouteBranch,
  RouteManifest,
} from "../../router/utils";
import type { ServerBuild } from "../../server-runtime/build";

type SerializedError = {
  message: string;
  stack?: string;
};

// Object passed to RemixContext.Provider
export interface FrameworkContextObject {
  routeDiscoveryRuntime?: RouteDiscoveryRuntime;
  routeDiscoveryState?: DiscoveryState;
  manifest: AssetsManifest;
  routeModules: RouteModules;
  criticalCss?: CriticalCss;
  serverHandoffString?: string;
  future: FutureConfig;
  ssr: boolean;
  isSpaMode: boolean;
  unstable_apiOnly?: boolean;
  unstable_apiServerOrigin?: string;
  routeDiscovery: ServerBuild["routeDiscovery"];
  nonce?: string;
  serializeError?(error: Error): SerializedError;
  renderMeta?: {
    didRenderScripts?: boolean;
    onScriptsRendered?: () => void;
    scriptsPromise?: Promise<void>;
    scriptsTimedOut?: boolean;
    streamCache?: Record<
      number,
      Promise<void> & {
        result?: {
          done: boolean;
          value: string;
        };
        error?: unknown;
      }
    >;
  };
}

// Additional React-Router information needed at runtime, but not hydrated
// through RemixContext
export interface EntryContext extends FrameworkContextObject {
  /**
   * @deprecated This property was an internal implementation detail and was
   * never intended for use in `entry.server.tsx`. It is always an empty array.
   */
  branches: RouteBranch<DataRouteObject>[];
  staticHandlerContext: StaticHandlerContext;
  serverHandoffStream?: ReadableStream<Uint8Array>;
}

export interface FutureConfig {
  unstable_customRouteDiscovery?: boolean;
}

export type CriticalCss = string | { rel: "stylesheet"; href: string };

export interface AssetsManifest {
  entry: {
    imports: string[];
    module: string;
  };
  routes: RouteManifest<EntryRoute>;
  url: string;
  version: string;
  hmr?: {
    timestamp?: number;
    runtime: string;
  };
  sri?: Record<string, string> | true;
  // Client-only: set at runtime by `<Links crossOrigin>` so stylesheet
  // preloads/prefetches created outside of `<Links>` use the same CORS mode
  crossOrigin?: "anonymous" | "use-credentials";
}
