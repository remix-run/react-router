
import { ActionFunctionArgs, LoaderFunctionArgs, RouterContextProvider } from "../router/utils.js";
import { AssetsManifest, CriticalCss, EntryContext, FutureConfig } from "../dom/ssr/entry.js";
import { ServerRouteManifest } from "./routes.js";
import { ServerInstrumentation } from "../router/instrumentation.js";

//#region lib/server-runtime/build.d.ts
type OptionalCriticalCss = CriticalCss | undefined;
/**
 * The output of the compiler for the server build.
 */
interface ServerBuild {
  entry: {
    module: ServerEntryModule;
  };
  routes: ServerRouteManifest;
  assets: AssetsManifest;
  basename?: string | undefined;
  publicPath: string;
  assetsBuildDirectory: string;
  future: FutureConfig;
  /**
   * Whether runtime server requests are supported, including API-only builds.
   */
  ssr: boolean;
  /**
   * The origin to use for server requests in API-only mode.
   * @internal
   */
  unstable_apiServerOrigin?: string | undefined;
  /**
   * Whether production document rendering is disabled while data and route
   * discovery requests remain supported.
   * @internal
   */
  unstable_apiOnly?: boolean | undefined;
  unstable_getCriticalCss?: ((args: {
    pathname: string;
  }) => OptionalCriticalCss | Promise<OptionalCriticalCss>) | undefined;
  /**
   * @deprecated This is now done via a custom header during prerendering
   */
  isSpaMode: boolean;
  prerender: string[];
  routeDiscovery: {
    mode: "lazy" | "initial";
    manifestPath: string;
  };
  allowedActionOrigins?: string[] | false | undefined;
}
interface HandleDocumentRequestFunction {
  (request: Request, responseStatusCode: number, responseHeaders: Headers, context: EntryContext, loadContext: RouterContextProvider): Promise<Response> | Response;
}
interface HandleDataRequestFunction {
  (response: Response, args: {
    request: LoaderFunctionArgs["request"] | ActionFunctionArgs["request"];
    context: LoaderFunctionArgs["context"] | ActionFunctionArgs["context"];
    params: LoaderFunctionArgs["params"] | ActionFunctionArgs["params"];
  }): Promise<Response> | Response;
}
interface HandleErrorFunction {
  (error: unknown, args: {
    request: LoaderFunctionArgs["request"] | ActionFunctionArgs["request"];
    context: LoaderFunctionArgs["context"] | ActionFunctionArgs["context"];
    params: LoaderFunctionArgs["params"] | ActionFunctionArgs["params"];
  }): void;
}
/**
 * A module that serves as the entry point for a Remix app during server
 * rendering.
 */
interface ServerEntryModule {
  default: HandleDocumentRequestFunction;
  handleDataRequest?: HandleDataRequestFunction;
  handleError?: HandleErrorFunction;
  instrumentations?: ServerInstrumentation[];
  streamTimeout?: number;
}
//#endregion
export { HandleDataRequestFunction, HandleDocumentRequestFunction, HandleErrorFunction, ServerBuild, ServerEntryModule };