
import { DataRouteObject, RouteBranch, RouteManifest } from "../../router/utils.js";
import { StaticHandlerContext } from "../../router/router.js";
import { EntryRoute } from "./routes.js";
import { RouteModules } from "./routeModules.js";
import { DiscoveryState, RouteDiscoveryRuntime } from "./route-discovery.js";
import { ServerBuild } from "../../server-runtime/build.js";

//#region lib/dom/ssr/entry.d.ts
type SerializedError = {
  message: string;
  stack?: string;
};
interface FrameworkContextObject {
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
    streamCache?: Record<number, Promise<void> & {
      result?: {
        done: boolean;
        value: string;
      };
      error?: unknown;
    }>;
  };
}
interface EntryContext extends FrameworkContextObject {
  /**
   * @deprecated This property was an internal implementation detail and was
   * never intended for use in `entry.server.tsx`. It is always an empty array.
   */
  branches: RouteBranch<DataRouteObject>[];
  staticHandlerContext: StaticHandlerContext;
  serverHandoffStream?: ReadableStream<Uint8Array>;
}
interface FutureConfig {
  unstable_customRouteDiscovery?: boolean;
}
type CriticalCss = string | {
  rel: "stylesheet";
  href: string;
};
interface AssetsManifest {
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
  crossOrigin?: "anonymous" | "use-credentials";
}
//#endregion
export { AssetsManifest, CriticalCss, EntryContext, FrameworkContextObject, FutureConfig };