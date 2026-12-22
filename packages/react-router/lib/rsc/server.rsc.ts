// eslint-disable-next-line import/no-nodejs-modules
import { AsyncLocalStorage } from "node:async_hooks";
import * as React from "react";
import type { ReactFormState } from "react-dom/client";

import type {
  ClientActionFunction,
  ClientLoaderFunction,
  HeadersFunction,
  LinksFunction,
  MetaFunction,
} from "../dom/ssr/routeModules";
import { invariant as routerInvariant, type Location } from "../router/history";
import {
  createStaticHandler,
  isDataWithResponseInit,
  isMutationMethod,
  isResponse,
  isRedirectResponse,
  isRedirectStatusCode,
  type StaticHandler,
  type StaticHandlerContext,
} from "../router/router";
import {
  type ActionFunction,
  type LoaderFunction,
  type MiddlewareFunction,
  type Params,
  type ShouldRevalidateFunction,
  type RouteMatch,
  type RouteObject,
  type RouterContextProvider,
  type TrackedPromise,
  isAbsoluteUrl,
  isRouteErrorResponse,
  prependBasename,
  convertRouteMatchToUiMatch,
  redirect as baseRedirect,
  redirectDocument as baseRedirectDocument,
  replace as baseReplace,
  stripBasename,
} from "../router/utils";
import { getDocumentHeadersImpl } from "../server-runtime/headers";
import { sanitizeError } from "../server-runtime/errors";
import { ServerMode } from "../server-runtime/mode";
import { SINGLE_FETCH_REDIRECT_STATUS } from "../dom/ssr/single-fetch";
import {
  URL_LIMIT,
  MANIFEST_MATCH_COST_LIMIT,
  MANIFEST_PATH_THRESHOLD,
  getManifestPath,
  getPathsWithAncestors,
  shouldUseInitialRouteDiscovery,
} from "../dom/ssr/fog-of-war";
import { throwIfPotentialCSRFAttack } from "../actions";
import invariant from "../server-runtime/invariant";

import {
  Outlet as UNTYPED_Outlet,
  UNSAFE_AwaitContextProvider,
  UNSAFE_WithComponentProps,
  UNSAFE_WithHydrateFallbackProps,
  UNSAFE_WithErrorBoundaryProps,
  // @ts-ignore There are no types before the package build when used internally, so
  // we need to cast. If we add an alias for 'internal/react-server-client' to our
  // TSConfig, it breaks the Parcel build.
} from "react-router/internal/react-server-client";
import type {
  Await as AwaitType,
  Outlet as OutletType,
  RouteComponentProps,
  ErrorBoundaryProps,
  HydrateFallbackProps,
} from "../components";
import type {
  WithComponentProps as WithComponentPropsType,
  WithErrorBoundaryProps as WithErrorBoundaryPropsType,
  WithHydrateFallbackProps as WithHydrateFallbackPropsType,
} from "./with-props";

import {
  createRedirectErrorDigest,
  createRouteErrorResponseDigest,
} from "../errors";
import { getNormalizedPath } from "../server-runtime/urls";

const Outlet: typeof OutletType = UNTYPED_Outlet;
const WithComponentProps: typeof WithComponentPropsType =
  UNSAFE_WithComponentProps;
const WithErrorBoundaryProps: typeof WithErrorBoundaryPropsType =
  UNSAFE_WithErrorBoundaryProps;
const WithHydrateFallbackProps: typeof WithHydrateFallbackPropsType =
  UNSAFE_WithHydrateFallbackProps;

// Headers React Router manages on RSC responses. Letting apps set these could
// break the protocol (e.g. a stale Content-Length truncates the HTML document).
const RESERVED_RESPONSE_HEADERS = new Set([
  "content-encoding",
  "content-length",
  "content-type",
  "location",
  "react-router-resource",
  "transfer-encoding",
]);

// Framework Mode falls back to 4950ms so it fires before the 5000ms render abort
// in older `entry.server` files. RSC entries have no render abort to stay ahead of.
const DEFAULT_STREAM_TIMEOUT = 5000;

type HeaderOperation =
  | { type: "set" | "append"; name: string; value: string }
  | { type: "delete"; name: string };

class ResponseHeaders extends Headers {
  locked = false;
  operations: HeaderOperation[] = [];

  append(name: string, value: string) {
    this.assertWritable(name);
    super.append(name, value);
    this.record({ type: "append", name, value });
  }

  set(name: string, value: string) {
    this.assertWritable(name);
    super.set(name, value);
    this.record({ type: "set", name, value });
  }

  delete(name: string) {
    this.assertWritable(name);
    super.delete(name);
    this.record({ type: "delete", name });
  }

  private record(operation: HeaderOperation) {
    // Cookies are applied from the final Set-Cookie values instead
    if (operation.name.toLowerCase() !== "set-cookie") {
      this.operations.push(operation);
    }
  }

  private assertWritable(name: string) {
    if (this.locked) {
      throw new Error(responseCreatedMessage);
    }
    let lowerName = name.toLowerCase();
    if (
      RESERVED_RESPONSE_HEADERS.has(lowerName) ||
      lowerName.startsWith("x-remix-")
    ) {
      throw new Error(
        `The "${name}" header is managed by React Router and can't be set ` +
          "with unstable_responseHeaders().",
      );
    }
  }
}

const responseCreatedMessage =
  "The response headers and status can't be changed after the response has " +
  "been created. Call unstable_responseHeaders() and " +
  "unstable_responseStatus() in a server function, loader, action, or " +
  "middleware (before calling next()), not while rendering server components.";

type ServerContext = {
  headers: ResponseHeaders;
  redirect?: Response;
  request: Request;
  runningAction: boolean;
  status?: number;
};

const globalVar = (typeof globalThis !== "undefined" ? globalThis : global) as {
  ___reactRouterServerStorage___?: AsyncLocalStorage<ServerContext>;
};

const ServerStorage = (globalVar.___reactRouterServerStorage___ ??=
  new AsyncLocalStorage<ServerContext>());

/**
 * Returns the [`Request`](https://developer.mozilla.org/en-US/docs/Web/API/Request)
 * React Router is handling. Use it to read the URL, headers, or cookies from
 * Server Functions and server components, which don't receive a `request`
 * argument. It also works in loaders, actions, resource routes, and
 * middleware.
 *
 * The request's URL has the `.rsc` suffix of data requests removed, so it
 * matches the URL the user is on. Its method is the method of the incoming
 * request, so server components rendered in response to a form submission or a
 * Server Function call see the `POST` request.
 *
 * Throws when called outside of a request, for example at module scope.
 *
 * @example
 * "use server";
 * import { unstable_getRequest as getRequest } from "react-router";
 * import { getSession } from "./sessions";
 *
 * export async function addToCart(formData: FormData) {
 *   let session = await getSession(getRequest().headers.get("Cookie"));
 *   let userId = session.get("userId");
 *   if (!userId) throw new Error("Unauthorized");
 *   // ...
 * }
 *
 * @name unstable_getRequest
 * @public
 * @category RSC
 * @mode rsc
 * @returns The [`Request`](https://developer.mozilla.org/en-US/docs/Web/API/Request)
 * for the current request.
 */
export function getRequest() {
  const ctx = ServerStorage.getStore();

  if (!ctx)
    throw new Error(
      "getRequest must be called from within a React Server render context",
    );
  return ctx.request;
}

/**
 * Returns the outgoing response headers for the current request. Use it to
 * set headers, such as `Set-Cookie`, from server functions, loaders, actions,
 * resource routes, and middleware (before calling `next()`). It doesn't
 * contain the incoming request headers. Use `unstable_getRequest()` for those.
 *
 * `set`, `append`, and `delete` calls are applied in order, on top of its
 * other headers, to the response React Router creates for the route, so
 * middleware sees them on the response from `next()`, and its changes stay
 * on that response when it returns it. A fresh `Response`, `data()`, or
 * redirect that middleware returns or throws, before or after `next()`, keeps
 * its own headers and status and doesn't get them, unless middleware copies
 * them from the response `next()` returns. Error responses React Router
 * renders get them, with the error's status: for a thrown `Error`, or for a
 * non-redirect `Response` or `data()` thrown on a UI route, which renders the
 * route's `ErrorBoundary`. `Set-Cookie` headers are always appended, so `set`
 * and `delete` on `Set-Cookie` only affect the cookies set through
 * `unstable_responseHeaders()`.
 *
 * Headers React Router manages, such as `Content-Type`, `Content-Length`, and
 * `Location`, can't be set. Writes throw once the response has been created,
 * which includes while server components render.
 *
 * @example
 * "use server";
 * import { unstable_responseHeaders } from "react-router";
 * import { themeCookie } from "./cookies.server";
 *
 * export async function setTheme(formData: FormData) {
 *   let theme = String(formData.get("theme"));
 *   unstable_responseHeaders().append(
 *     "Set-Cookie",
 *     await themeCookie.serialize(theme),
 *   );
 * }
 *
 * @name unstable_responseHeaders
 * @public
 * @category RSC
 * @mode rsc
 * @returns The outgoing response {@link Headers} for the current request.
 */
export function responseHeaders(): Headers {
  return getWritableContext("unstable_responseHeaders()").headers;
}

/**
 * Sets the status of the response for the current request. Use it from server
 * functions, loaders, actions, resource routes, and middleware (before calling
 * `next()`), for example to return a 4xx status when a form submission fails
 * validation.
 *
 * The status replaces the one React Router would use for the route's
 * response. It doesn't apply to redirects, to errors (when a loader, action, or
 * middleware throws, the error's status is used), or to a `Response` that
 * middleware returns or throws, which keeps its own status. Use `redirect()` to
 * redirect.
 *
 * Throws once the response has been created, which includes while server
 * components render.
 *
 * @example
 * "use server";
 * import { unstable_responseStatus } from "react-router";
 *
 * export async function subscribe(formData: FormData) {
 *   if (!formData.get("email")) {
 *     unstable_responseStatus(400);
 *     return { error: "Email is required" };
 *   }
 *   // ...
 * }
 *
 * @name unstable_responseStatus
 * @public
 * @category RSC
 * @mode rsc
 * @param status The HTTP status code, from 200 to 599 excluding redirects and
 * statuses without a body (204, 205).
 * @returns {void}
 */
export function responseStatus(status: number): void {
  let ctx = getWritableContext("unstable_responseStatus()");
  if (
    !Number.isInteger(status) ||
    status < 200 ||
    status > 599 ||
    (status >= 300 && status < 400) ||
    // React Router always sends a body, which these statuses can't have
    status === 204 ||
    status === 205
  ) {
    throw new Error(
      `Invalid status ${status} passed to unstable_responseStatus(). Use a ` +
        "status from 200 to 599, except 204, 205, and 3xx statuses. Use " +
        "redirect() for redirects.",
    );
  }
  ctx.status = status;
}

function getWritableContext(name: string) {
  const ctx = ServerStorage.getStore();

  if (!ctx)
    throw new Error(
      `${name} must be called from within a React Server render context`,
    );
  // The storage is shared through `globalThis`, so the request may be handled
  // by another copy of React Router that doesn't support this API
  if (!ctx.headers)
    throw new Error(
      `${name} isn't supported by the copy of React Router handling this ` +
        "request. Make sure only one copy of react-router is installed.",
    );
  if (ctx.headers.locked) throw new Error(responseCreatedMessage);
  return ctx;
}

// Applies the status to a resource route's response, unless it is a redirect
function applyContextStatus(ctx: ServerContext, response: Response) {
  if (
    ctx.status === undefined ||
    ctx.status === response.status ||
    isRedirectStatusCode(response.status)
  ) {
    return response;
  }
  return new Response(response.body, {
    status: ctx.status,
    headers: response.headers,
  });
}

// Applies the staged headers to a response React Router created for the
// route. Responses middleware returns or throws don't get them. Writes throw
// from then on.
function applyContextHeaders(ctx: ServerContext, response: Response) {
  ctx.headers.locked = true;
  for (let cookie of ctx.headers.getSetCookie()) {
    response.headers.append("Set-Cookie", cookie);
  }
  for (let operation of ctx.headers.operations) {
    if (operation.type === "delete") {
      response.headers.delete(operation.name);
    } else if (operation.type === "append") {
      response.headers.append(operation.name, operation.value);
    } else {
      response.headers.set(operation.name, operation.value);
    }
  }
  return response;
}

export const redirect: typeof baseRedirect = (...args) => {
  const response = baseRedirect(...args);

  const ctx = ServerStorage.getStore();
  if (ctx && ctx.runningAction) {
    ctx.redirect = response;
  }

  return response;
};

export const redirectDocument: typeof baseRedirectDocument = (...args) => {
  const response = baseRedirectDocument(...args);

  const ctx = ServerStorage.getStore();
  if (ctx && ctx.runningAction) {
    ctx.redirect = response;
  }

  return response;
};

export const replace: typeof baseReplace = (...args) => {
  const response = baseReplace(...args);

  const ctx = ServerStorage.getStore();
  if (ctx && ctx.runningAction) {
    ctx.redirect = response;
  }

  return response;
};

const cachedResolvePromise: <T>(
  resolve: T,
) => Promise<PromiseSettledResult<Awaited<T>>> = React.cache(
  async <T>(resolve: T) => {
    return Promise.allSettled([resolve]).then((r) => r[0]);
  },
);

export const Await: typeof AwaitType = (async (
  props: React.ComponentProps<typeof AwaitType>,
) => {
  routerInvariant(
    "resolve" in props !== "unstable_promise" in props,
    "<Await> requires exactly one of `resolve` or `unstable_promise`",
  );
  let { children, errorElement } = props;
  let usePromise = "unstable_promise" in props;
  let promise = cachedResolvePromise(
    usePromise ? props.unstable_promise : props.resolve,
  );
  let resolved: Awaited<typeof promise> = await promise;

  if (resolved.status === "rejected" && !errorElement) {
    throw resolved.reason;
  }
  if (resolved.status === "rejected") {
    return React.createElement(UNSAFE_AwaitContextProvider, {
      children: React.createElement(React.Fragment, null, errorElement),
      value: usePromise
        ? resolved
        : ({ _tracked: true, _error: resolved.reason } as TrackedPromise),
    });
  }

  const toRender =
    typeof children === "function" ? children(resolved.value) : children;

  return React.createElement(UNSAFE_AwaitContextProvider, {
    children: toRender,
    value: usePromise
      ? resolved
      : ({ _tracked: true, _data: resolved.value } as TrackedPromise),
  });
}) as any;

type RSCRouteConfigEntryBase = {
  action?: ActionFunction;
  clientAction?: ClientActionFunction;
  clientLoader?: ClientLoaderFunction;
  clientMiddleware?: MiddlewareFunction<any>[];
  ErrorBoundary?: React.ComponentType<any>;
  handle?: any;
  headers?: HeadersFunction;
  HydrateFallback?: React.ComponentType<any>;
  Layout?: React.ComponentType<any>;
  links?: LinksFunction;
  loader?: LoaderFunction;
  meta?: MetaFunction;
  middleware?: MiddlewareFunction<any>[];
  shouldRevalidate?: ShouldRevalidateFunction;
};

/**
 * A route in an {@link unstable_RSCRouteConfig}. It takes the same route module
 * exports as a `lazy` route module, plus `id`, `path`, `index`, and `children`.
 *
 * @name unstable_RSCRouteConfigEntry
 * @category Types
 */
export type RSCRouteConfigEntry = RSCRouteConfigEntryBase & {
  id: string;
  path?: string;
  Component?: React.ComponentType<any>;
  lazy?: () => Promise<
    RSCRouteConfigEntryBase &
      (
        | {
            default?: React.ComponentType<any>;
            Component?: never;
          }
        | {
            default?: never;
            Component?: React.ComponentType<any>;
          }
      )
  >;
} & (
    | {
        index: true;
      }
    | {
        children?: RSCRouteConfigEntry[];
      }
  );

/**
 * The route config passed to {@link unstable_matchRSCServerRequest} in RSC
 * Data Mode. Each entry needs an `id`, and either a `Component` or a `lazy`
 * function that imports a route module.
 *
 * @example
 * import type { unstable_RSCRouteConfig as RSCRouteConfig } from "react-router";
 *
 * export const routes = [
 *   {
 *     id: "root",
 *     path: "",
 *     lazy: () => import("./root/route"),
 *     children: [
 *       { id: "home", index: true, lazy: () => import("./home/route") },
 *     ],
 *   },
 * ] satisfies RSCRouteConfig;
 *
 * @name unstable_RSCRouteConfig
 * @category Types
 */
export type RSCRouteConfig = Array<RSCRouteConfigEntry>;

type RSCRouteDataMatch = Omit<RouteMatch, "route"> & {
  route: RSCRouteConfigEntry;
};

/**
 * A route as sent to the client in an RSC payload, with its rendered
 * elements and client exports.
 *
 * @name unstable_RSCRouteManifest
 * @category Types
 */
export type RSCRouteManifest = {
  clientAction?: ClientActionFunction;
  clientLoader?: ClientLoaderFunction;
  clientMiddleware?: MiddlewareFunction<any>[];
  element?: React.ReactElement | false | null;
  /**
   * Set when the server skipped this route's server Component because the
   * route holds an error (`element` is `null`).  The client keeps the route's
   * `loaderData` missing so it fetches the element on a later navigation.
   * @private
   */
  _elementSkipped?: true;
  errorElement?: React.ReactElement;
  handle?: any;
  hasAction: boolean;
  hasComponent: boolean;
  hasLoader: boolean;
  hydrateFallbackElement?: React.ReactElement;
  id: string;
  index?: boolean;
  links?: LinksFunction;
  meta?: MetaFunction;
  parentId?: string;
  path?: string;
  shouldRevalidate?: ShouldRevalidateFunction;
};

/**
 * A matched route in an {@link unstable_RSCRenderPayload}.
 *
 * @name unstable_RSCRouteMatch
 * @category Types
 */
export type RSCRouteMatch = RSCRouteManifest & {
  params: Params;
  pathname: string;
  pathnameBase: string;
};

/**
 * The RSC payload for a document or navigation request. It carries the
 * matched routes with their rendered elements, loader and action data,
 * errors, and the location.
 *
 * @name unstable_RSCRenderPayload
 * @category Types
 */
export type RSCRenderPayload = {
  type: "render";
  actionData: Record<string, any> | null;
  basename: string | undefined;
  clientVersion?: string;
  errors: Record<string, any> | null;
  loaderData: Record<string, any>;
  location: Location;
  routeDiscovery: RouteDiscovery;
  matches: RSCRouteMatch[];
  // Additional routes we should patch into the router for subsequent navigations.
  // Mostly a collection of pathless/index routes that may be needed for complete
  // matching on upward navigations.  Only needed on the initial document request,
  // for SPA navigations the manifest call will handle these patches.
  patches?: Promise<RSCRouteManifest[]>;
  formState?: ReactFormState;
};

/**
 * The RSC payload for a route discovery request. It carries the routes to
 * add to the client router.
 *
 * @name unstable_RSCManifestPayload
 * @category Types
 */
export type RSCManifestPayload = {
  type: "manifest";
  // Routes we should patch into the router for subsequent navigations.
  patches: Promise<RSCRouteManifest[]>;
  // Set when `patches` contains every route, so the client can stop discovery.
  routeDiscovery?: { mode: "initial" };
};

export type RSCActionPayload = {
  type: "action";
  actionResult: Promise<unknown>;
  rerender?: Promise<RSCRenderPayload | RSCRedirectPayload>;
};

export type RSCRedirectPayload = {
  type: "redirect";
  status: number;
  location: string;
  replace: boolean;
  reload: boolean;
  actionResult?: Promise<unknown>;
};

/**
 * The payload {@link unstable_matchRSCServerRequest} encodes into the RSC
 * response. Check `type` to tell the variants apart: `"render"`, `"manifest"`,
 * `"action"` (a Server Function result), or `"redirect"`.
 *
 * @name unstable_RSCPayload
 * @category Types
 */
export type RSCPayload =
  | RSCRenderPayload
  | RSCManifestPayload
  | RSCActionPayload
  | RSCRedirectPayload;

/**
 * The `match` passed to the `generateResponse` option of
 * {@link unstable_matchRSCServerRequest}: the payload to encode, and the
 * status code and headers to send with it.
 *
 * @name unstable_RSCMatch
 * @category Types
 */
export type RSCMatch = {
  statusCode: number;
  headers: Headers;
  payload: RSCPayload;
};

/**
 * Your RSC bundler's `decodeAction` function, used for Server Functions
 * submitted by forms before JavaScript loads.
 *
 * @name unstable_DecodeActionFunction
 * @category Types
 */
export type DecodeActionFunction = (
  formData: FormData,
) => Promise<() => Promise<unknown>>;

/**
 * Your RSC bundler's `decodeFormState` function, used to return
 * `useActionState` state for forms submitted before JavaScript loads.
 *
 * @name unstable_DecodeFormStateFunction
 * @category Types
 */
export type DecodeFormStateFunction = (
  result: unknown,
  formData: FormData,
) => Promise<ReactFormState | undefined>;

/**
 * Your RSC bundler's `decodeReply` function, used to decode Server Function
 * arguments.
 *
 * @name unstable_DecodeReplyFunction
 * @category Types
 */
export type DecodeReplyFunction = (
  reply: FormData | string,
  options: { temporaryReferences: unknown },
) => Promise<unknown[]>;

/**
 * Your RSC bundler's `loadServerAction` function, used to load a Server
 * Function by ID.
 *
 * @name unstable_LoadServerActionFunction
 * @category Types
 */
export type LoadServerActionFunction = (id: string) => Promise<Function>;

export type RouteDiscovery =
  | {
      mode: "lazy";
      manifestPath?: string | undefined;
    }
  | {
      mode: "initial";
    };

/**
 * Matches the given routes to a [`Request`](https://developer.mozilla.org/en-US/docs/Web/API/Request)
 * and returns an [RSC](https://react.dev/reference/rsc/server-components)
 * [`Response`](https://developer.mozilla.org/en-US/docs/Web/API/Response)
 * encoding an {@link unstable_RSCPayload} for consumption by an [RSC](https://react.dev/reference/rsc/server-components)
 * enabled client router.
 *
 * Treat every React Server Function as a public endpoint. Server Functions are
 * not inherently associated with a route. Any route middleware that runs is
 * selected from the URL used to call a Server Function, but the client controls
 * both the Server Function identifier and the URL. Perform all access control
 * checks within each Server Function, or use a route action for
 * middleware-driven access control.
 *
 * @example
 * import {
 *   createTemporaryReferenceSet,
 *   decodeAction,
 *   decodeFormState,
 *   decodeReply,
 *   loadServerAction,
 *   renderToReadableStream,
 * } from "@vitejs/plugin-rsc/rsc";
 * import { unstable_matchRSCServerRequest as matchRSCServerRequest } from "react-router";
 * import { routes } from "./routes";
 *
 * export function fetchServer(request: Request) {
 *   return matchRSCServerRequest({
 *     createTemporaryReferenceSet,
 *     decodeAction,
 *     decodeFormState,
 *     decodeReply,
 *     loadServerAction,
 *     request,
 *     routes,
 *     generateResponse(match, options) {
 *       return new Response(renderToReadableStream(match.payload, options), {
 *         status: match.statusCode,
 *         headers: match.headers,
 *       });
 *     },
 *   });
 * }
 *
 * @name unstable_matchRSCServerRequest
 * @public
 * @category RSC
 * @mode rsc
 * @param opts Options
 * @param opts.allowedActionOrigins Hosts, other than the request's own origin,
 * that may submit actions and Server Functions, such as `"example.com"`. Use
 * `*` to match one subdomain level and `**` to match any number. A form
 * submission or Server Function call whose `Origin` header matches neither the
 * request URL's origin nor one of these patterns gets a `400` response without
 * running any route code.
 * @param opts.basename The basename to use when matching the request.
 * @param opts.createTemporaryReferenceSet A function that returns a temporary
 * reference set for the request, used to track temporary references in the [RSC](https://react.dev/reference/rsc/server-components)
 * stream.
 * @param opts.decodeAction Your `react-server-dom-xyz/server`'s `decodeAction`
 * function, responsible for loading a server action.
 * @param opts.decodeFormState A function responsible for decoding form state for
 * progressively enhanceable forms with React's [`useActionState`](https://react.dev/reference/react/useActionState)
 * using your `react-server-dom-xyz/server`'s `decodeFormState`.
 * @param opts.decodeReply Your `react-server-dom-xyz/server`'s `decodeReply`
 * function, used to decode the server function's arguments and bind them to the
 * implementation for invocation by the router.
 * @param opts.generateResponse A function responsible for using your
 * `renderToReadableStream` to generate a [`Response`](https://developer.mozilla.org/en-US/docs/Web/API/Response)
 * encoding the {@link unstable_RSCPayload}. It receives the `match`
 * (`payload`, `statusCode`, `headers`) and an `options` object
 * (`onError`, `signal`, `temporaryReferences`). Pass `options` to
 * `renderToReadableStream`: React Router's `onError` turns redirects and
 * `Response`s thrown while rendering server components into the response's
 * status and headers, and `signal` applies `streamTimeout` and request aborts.
 * @param opts.loadServerAction Your `react-server-dom-xyz/server`'s
 * `loadServerAction` function, used to load a server action by ID.
 * @param opts.clientVersion A version derived from the client build output used
 * to detect stale clients during lazy route discovery.
 * @param opts.onError An optional error handler, called with errors thrown from
 * loaders, actions, middleware, resource routes, Server Functions, and while
 * rendering server components, and with rejected cross-origin submissions.
 * Each error is reported once. Defaults to logging errors with `console.error`
 * unless the request was aborted.
 * @param opts.request The [`Request`](https://developer.mozilla.org/en-US/docs/Web/API/Request)
 * to match against.
 * @param opts.requestContext An instance of {@link RouterContextProvider}
 * that should be created per request, to be passed to [`action`](../../start/data/route-object#action)s,
 * [`loader`](../../start/data/route-object#loader)s and [middleware](../../how-to/middleware).
 * @param opts.routeDiscovery The route discovery configuration, used to determine
 * how the router should discover new routes during navigations. Defaults to
 * `{ mode: "lazy" }`, which requests route manifests from URLs ending in
 * `.manifest`. Set `manifestPath` to a root-relative pathname (i.e.,
 * `"/__manifest"`) to request them from that path, prefixed with the `basename`,
 * instead. URLs ending in `.manifest` then match your routes like any other URL.
 * @param opts.routes Your {@link unstable_RSCRouteConfigEntry | route definitions}.
 * @param opts.streamTimeout The number of milliseconds to wait for the
 * [RSC](https://react.dev/reference/rsc/server-components) stream to finish
 * once `generateResponse` is called. This covers the entire RSC render —
 * including async Server Components and any other pending promises in the
 * render, not only promises returned from a `loader` or `action`. When it
 * elapses, the `signal` passed to `generateResponse` aborts and pending work
 * rejects with a `"Server Timeout"` error. An `<Await>` in a Client Component
 * renders its `errorElement`, while a pending Server Component, including an
 * `<Await>` rendered in one, throws to the nearest error boundary. The timeout
 * is not reported to `onError`. Defaults to `5000`.
 * @returns A [`Response`](https://developer.mozilla.org/en-US/docs/Web/API/Response)
 * that contains the [RSC](https://react.dev/reference/rsc/server-components)
 * data for hydration.
 */
export async function matchRSCServerRequest({
  allowedActionOrigins,
  createTemporaryReferenceSet,
  basename,
  decodeReply,
  requestContext,
  routeDiscovery,
  loadServerAction,
  decodeAction,
  decodeFormState,
  clientVersion,
  onError,
  request,
  routes,
  streamTimeout = DEFAULT_STREAM_TIMEOUT,
  generateResponse: encodeResponse,
}: {
  allowedActionOrigins?: string[];
  createTemporaryReferenceSet: () => unknown;
  basename?: string;
  decodeReply?: DecodeReplyFunction;
  decodeAction?: DecodeActionFunction;
  decodeFormState?: DecodeFormStateFunction;
  requestContext?: RouterContextProvider;
  loadServerAction?: LoadServerActionFunction;
  clientVersion?: string;
  onError?: (error: unknown) => void;
  request: Request;
  routes: RSCRouteConfigEntry[];
  routeDiscovery?: RouteDiscovery;
  streamTimeout?: number;
  generateResponse: (
    match: RSCMatch,
    {
      onError,
      signal,
      temporaryReferences,
    }: {
      onError(error: unknown): string | undefined;
      signal: AbortSignal;
      temporaryReferences: unknown;
    },
  ) => Response;
}): Promise<Response> {
  let generateResponse = (
    match: RSCMatch,
    options: {
      onError(error: unknown): string | undefined;
      temporaryReferences: unknown;
    },
  ) => {
    let { signal, cleanup } = createStreamTimeoutSignal(
      request.signal,
      streamTimeout,
    );
    try {
      let response = encodeResponse(match, {
        ...options,
        signal,
        onError(error) {
          // The renderer reports the abort reason when the signal aborts, which
          // isn't an error in the app. Framework Mode doesn't report its stream
          // timeout either.
          if (signal.aborted && error === signal.reason) {
            return undefined;
          }
          return options.onError(error);
        },
      });
      // Preserve the payload type when middleware caches or clones this response.
      response.headers.set("Content-Type", "text/x-component");
      return cleanupOnStreamEnd(response, cleanup);
    } catch (error) {
      cleanup();
      throw error;
    }
  };

  let url = new URL(request.url);

  onError ??= (error: unknown) => {
    if (!request.signal.aborted) {
      console.error(
        // @ts-expect-error This is "private" from users but intended for internal use
        isRouteErrorResponse(error) && error.error ? error.error : error,
      );
    }
  };

  basename = basename || "/";
  let normalizedPath = url.pathname;
  if (url.pathname.endsWith("/_.rsc")) {
    normalizedPath = url.pathname.replace(/_\.rsc$/, "");
  } else if (url.pathname.endsWith(".rsc")) {
    normalizedPath = url.pathname.replace(/\.rsc$/, "");
  }

  if (
    stripBasename(normalizedPath, basename) !== "/" &&
    normalizedPath.endsWith("/")
  ) {
    normalizedPath = normalizedPath.slice(0, -1);
  }
  url.pathname = normalizedPath;
  basename =
    basename.length > normalizedPath.length ? normalizedPath : basename;

  let routerRequest = new Request(url.toString(), {
    method: request.method,
    headers: request.headers,
    body: request.body,
    signal: request.signal,
    duplex: request.body ? "half" : undefined,
  } as RequestInit);

  const temporaryReferences = createTemporaryReferenceSet();

  const requestUrl = new URL(request.url);
  let manifestPath =
    routeDiscovery?.mode === "lazy" ? routeDiscovery.manifestPath : undefined;
  if (isManifestRequest(requestUrl, manifestPath, basename)) {
    let response = await generateManifestResponse(
      routes,
      basename,
      request,
      generateResponse,
      temporaryReferences,
      routeDiscovery,
      clientVersion,
    );
    // Pass the manifest through SSR without rendering it to HTML
    return tagResourceResponse(response);
  }

  let isDataRequest = isReactServerRequest(requestUrl);

  // Explode lazy functions out the routes so we can use middleware
  // TODO: This isn't ideal but we can't do it through `lazy()` in the router,
  // and if we move to `lazy: {}` then we lose all the other things from the
  // `RSCRouteConfigEntry` like `Layout` etc.
  // RSC lazy modules can export middleware, unlike core router lazy functions.
  // We resolve them below before querying the static handler, matching on the
  // same normalized path the static handler uses so that every route it runs
  // has its lazy middleware attached.
  let staticHandler = createStaticHandler(routes as RouteObject[], {
    basename,
  });
  let matches = staticHandler.match(getRSCNormalizedPath(routerRequest)) as
    | RSCRouteDataMatch[]
    | null;
  if (matches) {
    await Promise.all(matches.map((m) => explodeLazyRoute(m.route)));
  }

  const ctx: ServerContext = {
    headers: new ResponseHeaders(),
    request: routerRequest,
    runningAction: false,
  };
  const leafMatch = matches?.[matches.length - 1];
  if (
    !isDataRequest &&
    leafMatch &&
    !leafMatch.route.Component &&
    !leafMatch.route.ErrorBoundary
  ) {
    let response = await ServerStorage.run(ctx, () =>
      generateResourceResponse(
        ctx,
        routerRequest,
        staticHandler,
        leafMatch.route.id,
        requestContext,
        onError,
      ),
    );
    // Middleware can return its own response without React Router creating one
    ctx.headers.locked = true;
    return normalizeResourceResponse(request, response);
  }

  let response = await generateRenderResponse(
    ctx,
    routerRequest,
    staticHandler,
    basename,
    isDataRequest,
    decodeReply,
    requestContext,
    loadServerAction,
    decodeAction,
    decodeFormState,
    onError,
    generateResponse,
    temporaryReferences,
    allowedActionOrigins,
    routeDiscovery,
    clientVersion,
  );
  // Middleware can return its own response without React Router creating one
  ctx.headers.locked = true;
  // The front end uses this to know whether a 4xx/5xx status came from app code
  // or never reached the origin server. Middleware can return a `fetch()`
  // response, whose headers are immutable, so that one is copied.
  try {
    response.headers.set("X-Remix-Response", "yes");
  } catch {
    response = new Response(response.body, response);
    response.headers.set("X-Remix-Response", "yes");
  }
  return normalizeResourceResponse(request, response);
}

// Aborts after `streamTimeout`, or when the request aborts, so the renderer
// rejects streamed promises that are still pending
function createStreamTimeoutSignal(
  requestSignal: AbortSignal,
  streamTimeout: number,
) {
  let controller = new AbortController();
  let timeoutId = setTimeout(() => {
    controller.abort(new Error("Server Timeout"));
    cleanup();
  }, streamTimeout);
  let onRequestAbort = () => {
    controller.abort(requestSignal.reason);
    cleanup();
  };
  let cleanup = () => {
    clearTimeout(timeoutId);
    requestSignal.removeEventListener("abort", onRequestAbort);
  };
  if (requestSignal.aborted) {
    onRequestAbort();
  } else {
    requestSignal.addEventListener("abort", onRequestAbort);
  }
  return { signal: controller.signal, cleanup };
}

// Clear the stream timeout once the response body closes, errors, or is cancelled
function cleanupOnStreamEnd(response: Response, cleanup: () => void) {
  if (!response.body) {
    cleanup();
    return response;
  }
  // Piping a locked body would leave the new response pending forever, and
  // piping one that was already read would make it look empty
  if (response.bodyUsed || response.body.locked) {
    throw new TypeError("generateResponse returned a used response body");
  }
  let { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  response.body.pipeTo(writable).then(cleanup, cleanup);
  return new Response(readable, response);
}

function normalizeResourceResponse(
  request: Request,
  response: Response,
): Response {
  if (
    request.method === "HEAD" &&
    response.headers.get("React-Router-Resource") === "true"
  ) {
    // Release a discarded resource stream after middleware has finished, without
    // waiting for cleanup or letting a cancellation error change the response.
    response.body?.cancel().catch(() => {});
    return new Response(null, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }
  return response;
}

async function generateManifestResponse(
  routes: RSCRouteConfigEntry[],
  basename: string | undefined,
  request: Request,
  generateResponse: (
    match: RSCMatch,
    options: {
      onError(error: unknown): string | undefined;
      temporaryReferences: unknown;
    },
  ) => Response,
  temporaryReferences: unknown,
  routeDiscovery: RouteDiscovery | undefined,
  clientVersion: string | undefined,
) {
  let url = new URL(request.url);
  if (url.toString().length > URL_LIMIT) {
    return new Response(null, {
      statusText: "Bad Request",
      status: 400,
    });
  }

  if (
    clientVersion !== undefined &&
    clientVersion !== url.searchParams.get("version")
  ) {
    return new Response(null, {
      status: 204,
      headers: {
        "X-Remix-Reload-Document": "true",
      },
    });
  }

  let generateAllRoutePatchesResponse = () => {
    let payload: RSCManifestPayload = {
      type: "manifest",
      patches: getAllRoutePatches(routes, basename),
      routeDiscovery: { mode: "initial" },
    };
    return generateResponse(
      {
        statusCode: 200,
        headers: new Headers({
          "Content-Type": "text/x-component",
          Vary: "Content-Type",
        }),
        payload,
      },
      { temporaryReferences, onError: defaultOnError },
    );
  };

  if (routeDiscovery?.mode === "initial") {
    return generateAllRoutePatchesResponse();
  }

  let pathParam = url.searchParams.get("paths");
  let pathnames = pathParam
    ? Array.from(
        new Set(
          pathParam
            .split(",")
            .filter(Boolean)
            .map((path) => (path.startsWith("/") ? path : `/${path}`)),
        ),
      )
    : routeDiscovery?.manifestPath
      ? []
      : [
          url.pathname
            .replace(/\/_\.manifest$/, "/")
            .replace(/\.manifest$/, ""),
        ];
  // Only use the core router for matching; getManifestRoute loads RSC lazy modules.
  let staticHandler =
    routes.length > 0
      ? createStaticHandler(routes as RouteObject[], { basename })
      : undefined;

  // Each path can scan every candidate branch, so respond with all routes once
  // the batch is both large and over the matching budget. The client then
  // switches to initial discovery.
  if (
    staticHandler &&
    pathnames.length > MANIFEST_PATH_THRESHOLD &&
    pathnames.length * (staticHandler._matchCost ?? 0) >
      MANIFEST_MATCH_COST_LIMIT
  ) {
    return generateAllRoutePatchesResponse();
  }

  let routeIds = new Set<string>();
  let matchedRoutes = staticHandler
    ? pathnames
        .flatMap((pathname) => {
          let pathnameMatches = staticHandler.match(pathname) as
            | RSCRouteDataMatch[]
            | null;
          return (
            pathnameMatches?.map((m, i) => ({
              ...m.route,
              parentId: pathnameMatches[i - 1]?.route.id,
            })) ?? []
          );
        })
        .filter((route) => {
          if (!routeIds.has(route.id)) {
            routeIds.add(route.id);
            return true;
          }
          return false;
        })
    : [];
  let payload: RSCManifestPayload = {
    type: "manifest",
    patches: Promise.all(matchedRoutes.map((route) => getManifestRoute(route))),
  };

  return generateResponse(
    {
      statusCode: 200,
      headers: new Headers({
        "Content-Type": "text/x-component",
      }),
      payload,
    },
    { temporaryReferences, onError: defaultOnError },
  );
}

function prependBasenameToRedirectResponse(
  response: Response,
  basename: string | undefined = "/",
): Response {
  if (basename === "/") {
    return response;
  }

  let redirect = response.headers.get("Location");
  if (!redirect || isAbsoluteUrl(redirect)) {
    return response;
  }

  response.headers.set(
    "Location",
    prependBasename({ basename, pathname: redirect }),
  );
  return response;
}

async function processServerAction(
  request: Request,
  basename: string | undefined,
  decodeReply: DecodeReplyFunction | undefined,
  loadServerAction: LoadServerActionFunction | undefined,
  decodeAction: DecodeActionFunction | undefined,
  decodeFormState: DecodeFormStateFunction | undefined,
  onError: ((error: unknown) => void) | undefined,
  temporaryReferences: unknown,
): Promise<
  | {
      skipRevalidation: boolean;
      revalidationRequest: Request;
      actionResult?: Promise<unknown>;
      actionError?: { error: unknown };
      formState?: ReactFormState;
    }
  | Response
  | undefined
> {
  const getRevalidationRequest = () =>
    new Request(request.url, {
      method: "GET",
      headers: request.headers,
      signal: request.signal,
    });

  const isFormRequest = canDecodeWithFormData(
    request.headers.get("Content-Type"),
  );
  const actionId = request.headers.get("rsc-action-id");
  if (actionId) {
    if (!decodeReply || !loadServerAction) {
      throw new Error(
        "Cannot handle enhanced server action without decodeReply and loadServerAction functions",
      );
    }

    const reply = isFormRequest
      ? await request.formData()
      : await request.text();

    const actionArgs = await decodeReply(reply, { temporaryReferences });
    const action = await loadServerAction(actionId);
    const serverAction = action.bind(null, ...actionArgs);

    let actionResult = Promise.resolve(serverAction());
    let actionError: { error: unknown } | undefined;
    try {
      // Wait for actions to finish regardless of state
      await actionResult;
    } catch (error) {
      if (isResponse(error)) {
        return error;
      }
      // The error is propagated to the client through the result promise in the stream
      onError?.(error);
      actionError = { error };
    }

    let maybeFormData = actionArgs.length === 1 ? actionArgs[0] : actionArgs[1];
    let formData =
      maybeFormData &&
      typeof maybeFormData === "object" &&
      maybeFormData instanceof FormData
        ? maybeFormData
        : null;

    let skipRevalidation = formData?.has("$SKIP_REVALIDATION") ?? false;

    return {
      actionResult,
      actionError,
      revalidationRequest: getRevalidationRequest(),
      skipRevalidation,
    };
  } else if (isFormRequest) {
    const formData = await request.clone().formData();
    if (Array.from(formData.keys()).some((k) => k.startsWith("$ACTION_"))) {
      if (!decodeAction) {
        throw new Error(
          "Cannot handle form actions without a decodeAction function",
        );
      }
      const action = await decodeAction(formData);
      let formState = undefined;
      try {
        let result = await action();
        if (isRedirectResponse(result)) {
          result = prependBasenameToRedirectResponse(result, basename);
        }
        formState = await decodeFormState?.(result, formData);
      } catch (error) {
        if (isRedirectResponse(error)) {
          return prependBasenameToRedirectResponse(error, basename);
        }
        if (isResponse(error)) {
          return error;
        }
        onError?.(error);
      }
      return {
        formState,
        revalidationRequest: getRevalidationRequest(),
        skipRevalidation: false,
      };
    }
  }
}

async function generateResourceResponse(
  ctx: ServerContext,
  request: Request,
  staticHandler: StaticHandler,
  routeId: string,
  requestContext: RouterContextProvider | undefined,
  onError: ((error: unknown) => void) | undefined,
) {
  try {
    let response = await staticHandler.queryRoute(request, {
      routeId,
      requestContext,
      async generateMiddlewareResponse(queryRoute) {
        try {
          let response = await queryRoute(request);
          return applyContextHeaders(
            ctx,
            applyContextStatus(ctx, tagResourceResponse(response)),
          );
        } catch (error) {
          return generateErrorResponse(error);
        }
      },
      normalizePath: getRSCNormalizedPath,
    });
    // Middleware can short-circuit before the response-generation callback runs.
    return tagResourceResponse(response);
  } catch (error) {
    return generateErrorResponse(error);
  }

  function generateErrorResponse(error: unknown) {
    let response: Response;
    if (isResponse(error)) {
      response = error;
    } else if (isRouteErrorResponse(error)) {
      onError?.(error);
      const errorMessage =
        typeof error.data === "string" ? error.data : error.statusText;
      response = new Response(errorMessage, {
        status: error.status,
        statusText: error.statusText,
      });
    } else {
      onError?.(error);
      response = new Response("Internal Server Error", { status: 500 });
    }

    // The error's status wins over `unstable_responseStatus()`
    return applyContextHeaders(ctx, tagResourceResponse(response));
  }
}

function tagResourceResponse(response: Response) {
  const headers = new Headers(response.headers);
  headers.set("React-Router-Resource", "true");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function generateRenderResponse(
  ctx: ServerContext,
  request: Request,
  staticHandler: StaticHandler,
  basename: string | undefined,
  isDataRequest: boolean,
  decodeReply: DecodeReplyFunction | undefined,
  requestContext: RouterContextProvider | undefined,
  loadServerAction: LoadServerActionFunction | undefined,
  decodeAction: DecodeActionFunction | undefined,
  decodeFormState: DecodeFormStateFunction | undefined,
  onError: ((error: unknown) => void) | undefined,
  generateResponse: (
    match: RSCMatch,
    options: {
      onError(error: unknown): string | undefined;
      temporaryReferences: unknown;
    },
  ) => Response,
  temporaryReferences: unknown,
  allowedActionOrigins: string[] | undefined,
  routeDiscovery: RouteDiscovery | undefined,
  clientVersion: string | undefined,
): Promise<Response> {
  if (isMutationMethod(request.method)) {
    try {
      throwIfPotentialCSRFAttack(request, allowedActionOrigins);
    } catch (error) {
      onError?.(error);
      // Pass the rejection through SSR without rendering application code.
      return tagResourceResponse(new Response("Bad Request", { status: 400 }));
    }
  }

  // If this is a RR submission data request, we just want the `actionData` but
  // don't want to call any loaders or render any components back in the
  // response - that will happen in the subsequent revalidation request
  let url = new URL(request.url);
  let isSubmission = isMutationMethod(request.method);
  let routeIdsToLoad =
    !isSubmission && url.searchParams.has("_routes")
      ? url.searchParams.get("_routes")!.split(",")
      : null;

  let actionResult: Promise<unknown> | undefined;
  let actionError: { error: unknown } | undefined;
  let handledSubmission = false;
  // Server components render after the response is created, so
  // `unstable_responseHeaders()` can't affect it from there
  let encodeResponse = generateResponse;
  generateResponse = (match, options) => {
    ctx.headers.locked = true;
    return encodeResponse(match, {
      ...options,
      // Errors thrown while rendering server components only reach the
      // renderer's `onError`. Redirects and `Response`s are encoded into a
      // digest instead of being reported, a Server Function's error was
      // already reported when it was called, and an aborted request's render
      // reports the abort reason, which isn't an error in the app.
      onError(error) {
        let digest = options.onError(error);
        if (
          digest === undefined &&
          !request.signal.aborted &&
          !(actionError && error === actionError.error)
        ) {
          onError?.(error);
        }
        return digest;
      },
    });
  };
  // React Router's responses for the route get the staged headers, including
  // the error responses it renders
  let generateRouteResponse: typeof generateResponse = (match, options) =>
    applyContextHeaders(ctx, generateResponse(match, options));

  const result = await ServerStorage.run(ctx, () =>
    staticHandler.query(request, {
      requestContext,
      skipLoaderErrorBubbling: isDataRequest,
      // Data requests revalidate in a follow-up request, but document requests
      // need loader data to render the page
      skipRevalidation: isSubmission && isDataRequest,
      ...(routeIdsToLoad
        ? { filterMatchesToLoad: (m) => routeIdsToLoad!.includes(m.route.id) }
        : {}),
      normalizePath: getRSCNormalizedPath,
      async generateMiddlewareResponse(query, { isErrorRender } = {}) {
        // If this is an RSC server action, process that and then call query as a
        // revalidation.  If this is a RR Form/Fetcher submission,
        // `processServerAction` will fall through as a no-op and we'll pass the
        // POST `request` to `query` and process our action there.
        let formState: ReactFormState | undefined;
        let skipRevalidation = false;
        // Error renders don't reach the route handlers, so there's no
        // submission to process. Middleware that doesn't await `next()` can
        // reach the handlers twice, so process the submission at most once.
        if (isSubmission && !isErrorRender && !handledSubmission) {
          handledSubmission = true;
          ctx.runningAction = true;
          let result = await processServerAction(
            request,
            basename,
            decodeReply,
            loadServerAction,
            decodeAction,
            decodeFormState,
            onError,
            temporaryReferences,
          ).finally(() => {
            ctx.runningAction = false;
          });

          if (isResponse(result)) {
            return generateRedirectResponse(
              result,
              actionResult,
              basename,
              isDataRequest,
              generateRouteResponse,
              temporaryReferences,
              result === ctx.redirect
                ? undefined
                : (ctx.redirect as unknown as Response)?.headers,
            );
          }

          skipRevalidation = result?.skipRevalidation ?? false;
          actionResult = result?.actionResult;
          actionError = result?.actionError;
          formState = result?.formState;
          request = result?.revalidationRequest ?? request;

          if (ctx.redirect) {
            return generateRedirectResponse(
              ctx.redirect,
              actionResult,
              basename,
              isDataRequest,
              generateRouteResponse,
              temporaryReferences,
              undefined,
            );
          }
        }

        let staticContext = await query(
          request,
          skipRevalidation ? { filterMatchesToLoad: () => false } : undefined,
        );

        if (isResponse(staticContext)) {
          return generateRedirectResponse(
            staticContext,
            actionResult,
            basename,
            isDataRequest,
            generateRouteResponse,
            temporaryReferences,
            ctx.redirect?.headers,
          );
        }

        if (staticContext.errors) {
          Object.values(staticContext.errors).forEach((error) => {
            // @ts-expect-error This is "private" from users but intended for internal use
            if (!isRouteErrorResponse(error) || error.error) {
              onError?.(error);
            }
          });
        }

        return generateStaticContextResponse(
          staticHandler,
          basename,
          generateRouteResponse,
          // The error's status wins over `unstable_responseStatus()`, as it
          // does in Framework Mode
          staticContext.errors
            ? staticContext.statusCode
            : (ctx.status ?? staticContext.statusCode),
          routeIdsToLoad,
          isDataRequest,
          isSubmission,
          actionResult,
          formState,
          staticContext,
          temporaryReferences,
          skipRevalidation,
          ctx.redirect?.headers,
          routeDiscovery,
          clientVersion,
        );
      },
    }),
  );

  if (isRedirectResponse(result)) {
    return generateRedirectResponse(
      result,
      actionResult,
      basename,
      isDataRequest,
      generateResponse,
      temporaryReferences,
      ctx.redirect?.headers,
    );
  }

  invariant(isResponse(result), "Expected a response from query");

  let contentType = result.headers
    .get("Content-Type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (contentType !== "text/x-component") {
    return tagResourceResponse(result);
  }

  return result;
}

function generateRedirectResponse(
  response: Response,
  actionResult: Promise<unknown> | undefined,
  basename: string | undefined,
  isDataRequest: boolean,
  generateResponse: (
    match: RSCMatch,
    options: {
      onError(error: unknown): string | undefined;
      temporaryReferences: unknown;
    },
  ) => Response,
  temporaryReferences: unknown,
  sideEffectRedirectHeaders: Headers | undefined,
) {
  let redirect = response.headers.get("Location")!;

  if (isDataRequest && basename) {
    redirect = stripBasename(redirect, basename) || redirect;
  }

  let payload: RSCRedirectPayload = {
    type: "redirect",
    location: redirect,
    reload: response.headers.get("X-Remix-Reload-Document") === "true",
    replace: response.headers.get("X-Remix-Replace") === "true",
    status: response.status,
    actionResult,
  };

  // Preserve non-internal headers on the user-created redirect and merge in
  // any side-effect redirect headers
  let headers = new Headers(
    sideEffectRedirectHeaders === response.headers
      ? undefined
      : sideEffectRedirectHeaders,
  );
  for (const [key, value] of response.headers.entries()) {
    headers.append(key, value);
  }
  headers.delete("Location");
  headers.delete("X-Remix-Reload-Document");
  headers.delete("X-Remix-Replace");
  // Remove Content-Length because node:http will truncate the response body
  // to match the Content-Length header, which can result in incomplete data
  // if the actual encoded body is longer.
  // https://nodejs.org/api/http.html#class-httpclientrequest
  headers.delete("Content-Length");
  headers.set("Content-Type", "text/x-component");

  return generateResponse(
    {
      statusCode: SINGLE_FETCH_REDIRECT_STATUS,
      headers,
      payload,
    },
    { temporaryReferences, onError: defaultOnError },
  );
}

async function generateStaticContextResponse(
  staticHandler: StaticHandler,
  basename: string | undefined,
  generateResponse: (
    match: RSCMatch,
    options: {
      onError(error: unknown): string | undefined;
      temporaryReferences: unknown;
    },
  ) => Response,
  statusCode: number,
  routeIdsToLoad: string[] | null,
  isDataRequest: boolean,
  isSubmission: boolean,
  actionResult: Promise<unknown> | undefined,
  formState: ReactFormState | undefined,
  staticContext: StaticHandlerContext,
  temporaryReferences: unknown,
  skipRevalidation: boolean,
  sideEffectRedirectHeaders: Headers | undefined,
  routeDiscovery: RouteDiscovery | undefined,
  clientVersion: string | undefined,
): Promise<Response> {
  if (staticContext.errors) {
    staticContext.errors = Object.fromEntries(
      Object.entries(staticContext.errors).map(([key, error]) => [
        key,
        isRouteErrorResponse(error)
          ? Object.fromEntries(Object.entries(error))
          : error,
      ]),
    );
  }

  // In the RSC world we set `hasLoader:true` eve if a route doesn't have a
  // loader so that we always make the single fetch call to get the rendered
  // `element`.  We add a `null` value for any of the routes that don't
  // actually have a loader so the single fetch logic can find a result for
  // the route.  This is a bit of a hack but allows us to re-use all the
  // existing logic.  This can go away if we ever fork off and re-implement a
  // standalone RSC `dataStrategy`. We also need to ensure that we don't set
  // `loaderData` to `null` for routes that have an error, otherwise they won't
  // be forced to revalidate on navigation.
  staticContext.matches.forEach((m) => {
    const routeHasNoLoaderData =
      staticContext.loaderData[m.route.id] === undefined;
    const routeHasError = Boolean(
      staticContext.errors && m.route.id in staticContext.errors,
    );
    if (routeHasNoLoaderData && !routeHasError) {
      staticContext.loaderData[m.route.id] = null;
    }
  });

  let headers = getDocumentHeadersImpl(
    staticContext,
    (match) => (match as RSCRouteDataMatch).route.headers,
    sideEffectRedirectHeaders,
  );

  // Remove Content-Length because node:http will truncate the response body
  // to match the Content-Length header, which can result in incomplete data
  // if the actual encoded body is longer.
  // https://nodejs.org/api/http.html#class-httpclientrequest
  headers.delete("Content-Length");

  const baseRenderPayload: Omit<RSCRenderPayload, "matches" | "patches"> = {
    type: "render",
    basename: staticContext.basename,
    clientVersion,
    routeDiscovery: routeDiscovery ?? { mode: "lazy" },
    actionData: staticContext.actionData,
    errors: staticContext.errors,
    loaderData: staticContext.loaderData,
    location: staticContext.location,
    formState,
  };

  const renderPayloadPromise = () =>
    getRenderPayload(
      baseRenderPayload,
      staticHandler,
      basename,
      routeIdsToLoad,
      isDataRequest,
      staticContext,
      routeDiscovery,
    );

  let payload: RSCRenderPayload | RSCActionPayload;

  if (actionResult) {
    // Don't await the payload so we can stream down the actionResult immediately
    payload = {
      type: "action",
      actionResult,
      rerender: skipRevalidation ? undefined : renderPayloadPromise(),
    };
  } else if (isSubmission && isDataRequest) {
    // Short circuit without matches on non server-action submissions since
    // we'll revalidate in a separate request
    payload = {
      ...baseRenderPayload,
      matches: [],
      patches: Promise.resolve([]),
    };
  } else {
    // Await the full RSC render on all normal requests
    payload = await renderPayloadPromise();
  }

  return generateResponse(
    {
      statusCode,
      headers,
      payload,
    },
    { temporaryReferences, onError: defaultOnError },
  );
}

async function getRenderPayload(
  baseRenderPayload: Omit<RSCRenderPayload, "matches" | "patches">,
  staticHandler: StaticHandler,
  basename: string | undefined,
  routeIdsToLoad: string[] | null,
  isDataRequest: boolean,
  staticContext: StaticHandlerContext,
  routeDiscovery: RouteDiscovery | undefined,
) {
  let routes = staticHandler.dataRoutes as unknown as RSCRouteConfigEntry[];
  // Figure out how deep we want to render server components based on any
  // triggered error boundaries and/or `routeIdsToLoad`
  let deepestRenderedRouteIdx = staticContext.matches.length - 1;
  // Capture parentIds for assignment on the RSCRouteMatch later
  let parentIds: Record<string, string | undefined> = {};

  staticContext.matches.forEach((m, i) => {
    if (i > 0) {
      parentIds[m.route.id] = staticContext.matches[i - 1].route.id;
    }
    if (
      staticContext.errors &&
      m.route.id in staticContext.errors &&
      deepestRenderedRouteIdx > i
    ) {
      deepestRenderedRouteIdx = i;
    }
  });

  let matchesPromise = Promise.all(
    (staticContext.matches as RSCRouteDataMatch[]).map((match, i) => {
      let isBelowErrorBoundary = i > deepestRenderedRouteIdx;
      let parentId = parentIds[match.route.id];
      return getRSCRouteMatch({
        staticContext,
        match,
        routeIdsToLoad,
        isBelowErrorBoundary,
        parentId,
      });
    }),
  );

  let pathname = staticContext.location.pathname;
  let useInitialRouteDiscovery =
    (routeDiscovery?.mode === "initial" && !isDataRequest) ||
    shouldUseInitialRouteDiscovery(pathname, staticHandler._matchCost);
  let patches: Promise<RSCRouteManifest[]>;
  if (useInitialRouteDiscovery) {
    patches = getAllRoutePatches(routes, basename).then((patches) =>
      patches.filter(
        (patch) => !staticContext.matches.some((m) => m.route.id === patch.id),
      ),
    );
  } else {
    patches = getAdditionalRoutePatches(
      // The full pathname is last and its matches are already in the payload.
      getPathsWithAncestors([pathname]).slice(0, -1),
      staticHandler,
      staticContext.matches.map((m) => m.route.id),
    );
  }

  return {
    ...baseRenderPayload,
    routeDiscovery: useInitialRouteDiscovery
      ? ({ mode: "initial" } satisfies RouteDiscovery)
      : baseRenderPayload.routeDiscovery,
    matches: await matchesPromise,
    patches,
  };
}

async function getRSCRouteMatch({
  staticContext,
  match,
  isBelowErrorBoundary,
  routeIdsToLoad,
  parentId,
}: {
  staticContext: StaticHandlerContext;
  match: RSCRouteDataMatch;
  isBelowErrorBoundary: boolean;
  routeIdsToLoad: string[] | null;
  parentId: string | undefined;
}) {
  const route = match.route;
  await explodeLazyRoute(route);
  const Layout = route.Layout || React.Fragment;
  const Component = route.Component;
  const ErrorBoundary = route.ErrorBoundary;
  const HydrateFallback = route.HydrateFallback;
  const loaderData = staticContext.loaderData[route.id];
  const actionData = staticContext.actionData?.[route.id];
  const params = match.params;
  // TODO: DRY this up once it's fully fleshed out
  let element: React.ReactElement | null | undefined = undefined;
  let elementSkipped = false;
  let shouldLoadRoute = !routeIdsToLoad || routeIdsToLoad.includes(route.id);
  // Only bother rendering Server Components for routes that we're surfacing,
  // so nothing at/below an error boundary and prune routes if included in
  // `routeIdsToLoad`.  This is specifically important when a middleware
  // or loader throws and we don't have any `loaderData` to pass through as
  // props leading to render-time errors of the server component
  if (
    Component &&
    shouldLoadRoute &&
    !isClientReference(Component) &&
    route.clientLoader == null &&
    staticContext.errors != null &&
    route.id in staticContext.errors &&
    !(route.id in staticContext.loaderData)
  ) {
    // A route that holds an error but has no `loaderData` entry (its loader or
    // middleware threw, or it caught a descendant's error) shows the applicable
    // error boundary, so skip rendering its server Component.  The client keeps
    // the route's `loaderData` missing so it fetches its element on a later
    // navigation that matches it.  Routes with a `clientLoader` keep their
    // element since it may recover from the error, and client Components don't
    // render here.  `null` instead of `undefined` avoids the missing element
    // warning for a leaf route initialized from this payload.
    element = null;
    elementSkipped = true;
  } else if (Component && shouldLoadRoute) {
    element = !isBelowErrorBoundary
      ? React.createElement(
          Layout,
          null,
          isClientReference(Component)
            ? React.createElement(WithComponentProps, { Component })
            : React.createElement(Component, {
                loaderData,
                actionData,
                params,
                matches: staticContext.matches.map((match) =>
                  convertRouteMatchToUiMatch(match, staticContext.loaderData),
                ),
              } satisfies RouteComponentProps),
        )
      : React.createElement(Outlet);
  }
  let error: unknown = undefined;

  if (ErrorBoundary && staticContext.errors) {
    error = staticContext.errors[route.id];
    // A server `ErrorBoundary` renders the error into the payload, so sanitize
    // it whenever Flight sanitizes the errors it sends to the client
    if (isReactProductionMode()) {
      error = sanitizeServerBoundaryError(error);
    }
  }
  // A route below the boundary rendering the error may not have run its
  // middleware (an ancestor's middleware threw), so only send its client error
  // and hydrate fallback UI.  Rendering the payload would run a server
  // `ErrorBoundary`, `HydrateFallback` or `Layout` without that middleware.
  const canRenderUI = (UI: React.ComponentType<any>) =>
    !isBelowErrorBoundary ||
    (isClientReference(UI) &&
      (!route.Layout || isClientReference(route.Layout)));
  const errorElement =
    ErrorBoundary && canRenderUI(ErrorBoundary)
      ? React.createElement(
          Layout,
          null,
          isClientReference(ErrorBoundary)
            ? React.createElement(WithErrorBoundaryProps, {
                Component: ErrorBoundary,
              })
            : React.createElement(ErrorBoundary, {
                loaderData,
                actionData,
                params,
                error,
              } satisfies ErrorBoundaryProps),
        )
      : undefined;
  const hydrateFallbackElement =
    HydrateFallback && canRenderUI(HydrateFallback)
      ? React.createElement(
          Layout,
          null,
          isClientReference(HydrateFallback)
            ? React.createElement(WithHydrateFallbackProps, {
                Component: HydrateFallback,
              })
            : React.createElement(HydrateFallback, {
                loaderData,
                actionData,
                params,
              } satisfies HydrateFallbackProps),
        )
      : undefined;

  const hmrRoute = route as RSCRouteConfigEntry & {
    __ensureClientRouteModuleForHMR?: unknown;
  };

  return {
    clientAction: route.clientAction,
    clientLoader: route.clientLoader,
    clientMiddleware: route.clientMiddleware,
    element,
    ...(elementSkipped ? { _elementSkipped: true as const } : {}),
    errorElement,
    handle: route.handle,
    hasAction: !!route.action,
    hasComponent: !!Component,
    hasLoader: !!route.loader,
    hydrateFallbackElement,
    id: route.id,
    index: "index" in route ? route.index : undefined,
    links: route.links,
    meta: route.meta,
    params,
    parentId,
    path: route.path,
    pathname: match.pathname,
    pathnameBase: match.pathnameBase,
    shouldRevalidate: route.shouldRevalidate,
    // Add an unused client-only export (if present) so HMR can support
    // switching between server-first and client-only routes during development
    ...(hmrRoute.__ensureClientRouteModuleForHMR
      ? {
          __ensureClientRouteModuleForHMR:
            hmrRoute.__ensureClientRouteModuleForHMR,
        }
      : {}),
  };
}

async function getManifestRoute(
  route: RSCRouteConfigEntry & { parentId: string | undefined },
): Promise<RSCRouteManifest> {
  await explodeLazyRoute(route);

  const Layout = route.Layout;
  // We send errorElement early in the manifest so we have it client
  // side for any client-side errors thrown during dataStrategy.  Patched routes
  // aren't queried, so their middleware doesn't run.  Only include client
  // references here, since rendering the payload would run a server
  // `ErrorBoundary` or `Layout` without that middleware.  Server error UI is
  // rendered when the route is matched through the normal query.
  const errorElement =
    route.ErrorBoundary &&
    isClientReference(route.ErrorBoundary) &&
    (!Layout || isClientReference(Layout))
      ? React.createElement(
          Layout || React.Fragment,
          null,
          React.createElement(route.ErrorBoundary),
        )
      : undefined;

  return {
    clientAction: route.clientAction,
    clientLoader: route.clientLoader,
    clientMiddleware: route.clientMiddleware,
    handle: route.handle,
    hasAction: !!route.action,
    hasComponent: !!route.Component,
    errorElement,
    hasLoader: !!route.loader,
    id: route.id,
    parentId: route.parentId,
    path: route.path,
    index: "index" in route ? route.index : undefined,
    links: route.links,
    meta: route.meta,
  };
}

async function explodeLazyRoute(route: RSCRouteConfigEntry) {
  if ("lazy" in route && route.lazy) {
    let {
      default: lazyDefaultExport,
      Component: lazyComponentExport,
      ...lazyProperties
    } = (await route.lazy()) as any;
    let Component = lazyComponentExport || lazyDefaultExport;
    if (Component && !route.Component) {
      route.Component = Component;
    }
    for (let [k, v] of Object.entries(lazyProperties)) {
      if (
        k !== "id" &&
        k !== "path" &&
        k !== "index" &&
        k !== "children" &&
        route[k as keyof RSCRouteConfigEntry] == null
      ) {
        route[k as keyof RSCRouteConfigEntry] = v;
      }
    }
    route.lazy = undefined;
  }
}

async function getAllRoutePatches(
  routes: RSCRouteConfigEntry[],
  basename: string | undefined,
): Promise<RSCRouteManifest[]> {
  let patches: RSCRouteManifest[] = [];

  async function traverse(
    route: RSCRouteConfigEntry,
    parentId: string | undefined,
  ) {
    let manifestRoute = await getManifestRoute({ ...route, parentId });
    patches.push(manifestRoute);
    if ("children" in route && route.children?.length) {
      for (let child of route.children) {
        await traverse(child, route.id);
      }
    }
  }

  for (let route of routes) {
    await traverse(route, undefined);
  }

  return patches;
}

async function getAdditionalRoutePatches(
  pathnames: string[],
  staticHandler: StaticHandler,
  matchedRouteIds: string[],
): Promise<RSCRouteManifest[]> {
  let patchRouteMatches = new Map<
    string,
    RSCRouteConfigEntry & { parentId: string | undefined }
  >();
  let matchedPaths = new Set<string>();

  for (const pathname of pathnames) {
    if (matchedPaths.has(pathname)) {
      continue;
    }
    matchedPaths.add(pathname);
    let matches =
      (staticHandler.match(pathname) as RSCRouteDataMatch[] | null) || [];
    matches.forEach((m, i) => {
      if (patchRouteMatches.get(m.route.id)) {
        return;
      }
      patchRouteMatches.set(m.route.id, {
        ...m.route,
        parentId: matches[i - 1]?.route.id,
      });
    });
  }

  let patches = await Promise.all(
    [...patchRouteMatches.values()]
      .filter((route) => !matchedRouteIds.some((id) => id === route.id))
      .map((route) => getManifestRoute(route)),
  );
  return patches;
}

// The `.rsc` suffix is stripped from the request URL before it reaches here
// and manifest requests are handled separately. Any other suffix, such as
// `.data`, is part of the path and only matches a route with that path.
function getRSCNormalizedPath(request: Request) {
  return getNormalizedPath(request, { stripDataSuffix: false });
}

export function isReactServerRequest(url: URL) {
  return url.pathname.endsWith(".rsc");
}

function isManifestRequest(
  url: URL,
  manifestPath: string | undefined,
  basename: string | undefined,
) {
  return manifestPath
    ? // Encode the path the way the client does when it builds the request URL
      url.pathname ===
        new URL(getManifestPath(manifestPath, basename), url).pathname
    : url.pathname.endsWith(".manifest");
}

function defaultOnError(error: unknown) {
  if (isRedirectResponse(error)) {
    return createRedirectErrorDigest(error);
  }
  if (isResponse(error) || isDataWithResponseInit(error)) {
    return createRouteErrorResponseDigest(error);
  }
}

function sanitizeServerBoundaryError(error: unknown) {
  // Internal route error responses (404, 405, etc.) carry the original `Error`,
  // which Flight would sanitize for a client `ErrorBoundary`
  if (isRouteErrorResponse(error)) {
    let internalError = (error as { error?: unknown }).error;
    return internalError instanceof Error
      ? {
          ...error,
          error: sanitizeError(internalError, ServerMode.Production),
        }
      : error;
  }
  return sanitizeError(error, ServerMode.Production);
}

// React selects its production build, which sanitizes errors sent to the
// client, from `process.env.NODE_ENV`.  Assume production when it can't be read.
function isReactProductionMode() {
  try {
    return process.env.NODE_ENV === "production";
  } catch {
    return true;
  }
}

function isClientReference(x: any) {
  try {
    return x.$$typeof === Symbol.for("react.client.reference");
  } catch {
    return false;
  }
}

function canDecodeWithFormData(contentType: string | null) {
  if (!contentType) return false;
  return (
    contentType.match(/\bapplication\/x-www-form-urlencoded\b/) ||
    contentType.match(/\bmultipart\/form-data\b/)
  );
}
