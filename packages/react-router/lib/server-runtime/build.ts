import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  RouterContextProvider,
} from "../router/utils";
import type {
  AssetsManifest,
  CriticalCss,
  EntryContext,
  FutureConfig,
} from "../dom/ssr/entry";
import type { ServerRouteManifest } from "./routes";
import type { ServerInstrumentation } from "../router/instrumentation";

type OptionalCriticalCss = CriticalCss | undefined;

/**
 * The output of the compiler for the server build.
 */
export interface ServerBuild {
  entry: {
    module: ServerEntryModule;
  };
  routes: ServerRouteManifest;
  assets: AssetsManifest;
  // Optional properties include `| undefined` so the generated
  // `virtual:react-router/server-build` module type, which declares every key,
  // is assignable to `ServerBuild` under `exactOptionalPropertyTypes`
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
  unstable_getCriticalCss?:
    | ((args: {
        pathname: string;
      }) => OptionalCriticalCss | Promise<OptionalCriticalCss>)
    | undefined;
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

export interface HandleDocumentRequestFunction {
  (
    request: Request,
    responseStatusCode: number,
    responseHeaders: Headers,
    context: EntryContext,
    loadContext: RouterContextProvider,
  ): Promise<Response> | Response;
}

export interface HandleDataRequestFunction {
  (
    response: Response,
    args: {
      request: LoaderFunctionArgs["request"] | ActionFunctionArgs["request"];
      context: LoaderFunctionArgs["context"] | ActionFunctionArgs["context"];
      params: LoaderFunctionArgs["params"] | ActionFunctionArgs["params"];
    },
  ): Promise<Response> | Response;
}

export interface HandleErrorFunction {
  (
    error: unknown,
    args: {
      request: LoaderFunctionArgs["request"] | ActionFunctionArgs["request"];
      context: LoaderFunctionArgs["context"] | ActionFunctionArgs["context"];
      params: LoaderFunctionArgs["params"] | ActionFunctionArgs["params"];
    },
  ): void;
}

/**
 * A module that serves as the entry point for a Remix app during server
 * rendering.
 */
export interface ServerEntryModule {
  default: HandleDocumentRequestFunction;
  handleDataRequest?: HandleDataRequestFunction;
  handleError?: HandleErrorFunction;
  instrumentations?: ServerInstrumentation[];
  streamTimeout?: number;
}
