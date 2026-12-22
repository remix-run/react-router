
import { Location } from "../router/history.js";
import { ActionFunction, LoaderFunction, MiddlewareFunction, Params, RouterContextProvider, ShouldRevalidateFunction } from "../router/utils.js";
import { ClientActionFunction, ClientLoaderFunction, HeadersFunction, LinksFunction, MetaFunction } from "../dom/ssr/routeModules.js";
import * as React$1 from "react";
import { ReactFormState } from "react-dom/client";

//#region lib/rsc/server.rsc.d.ts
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
declare function getRequest(): Request;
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
declare function responseHeaders(): Headers;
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
declare function responseStatus(status: number): void;
type RSCRouteConfigEntryBase = {
  action?: ActionFunction;
  clientAction?: ClientActionFunction;
  clientLoader?: ClientLoaderFunction;
  clientMiddleware?: MiddlewareFunction<any>[];
  ErrorBoundary?: React$1.ComponentType<any>;
  handle?: any;
  headers?: HeadersFunction;
  HydrateFallback?: React$1.ComponentType<any>;
  Layout?: React$1.ComponentType<any>;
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
type RSCRouteConfigEntry = RSCRouteConfigEntryBase & {
  id: string;
  path?: string;
  Component?: React$1.ComponentType<any>;
  lazy?: () => Promise<RSCRouteConfigEntryBase & ({
    default?: React$1.ComponentType<any>;
    Component?: never;
  } | {
    default?: never;
    Component?: React$1.ComponentType<any>;
  })>;
} & ({
  index: true;
} | {
  children?: RSCRouteConfigEntry[];
});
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
type RSCRouteConfig = Array<RSCRouteConfigEntry>;
/**
 * A route as sent to the client in an RSC payload, with its rendered
 * elements and client exports.
 *
 * @name unstable_RSCRouteManifest
 * @category Types
 */
type RSCRouteManifest = {
  clientAction?: ClientActionFunction;
  clientLoader?: ClientLoaderFunction;
  clientMiddleware?: MiddlewareFunction<any>[];
  element?: React$1.ReactElement | false | null;
  /**
   * Set when the server skipped this route's server Component because the
   * route holds an error (`element` is `null`).  The client keeps the route's
   * `loaderData` missing so it fetches the element on a later navigation.
   * @private
   */
  _elementSkipped?: true;
  errorElement?: React$1.ReactElement;
  handle?: any;
  hasAction: boolean;
  hasComponent: boolean;
  hasLoader: boolean;
  hydrateFallbackElement?: React$1.ReactElement;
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
type RSCRouteMatch = RSCRouteManifest & {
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
type RSCRenderPayload = {
  type: "render";
  actionData: Record<string, any> | null;
  basename: string | undefined;
  clientVersion?: string;
  errors: Record<string, any> | null;
  loaderData: Record<string, any>;
  location: Location;
  routeDiscovery: RouteDiscovery;
  matches: RSCRouteMatch[];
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
type RSCManifestPayload = {
  type: "manifest";
  patches: Promise<RSCRouteManifest[]>;
  routeDiscovery?: {
    mode: "initial";
  };
};
type RSCActionPayload = {
  type: "action";
  actionResult: Promise<unknown>;
  rerender?: Promise<RSCRenderPayload | RSCRedirectPayload>;
};
type RSCRedirectPayload = {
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
type RSCPayload = RSCRenderPayload | RSCManifestPayload | RSCActionPayload | RSCRedirectPayload;
/**
 * The `match` passed to the `generateResponse` option of
 * {@link unstable_matchRSCServerRequest}: the payload to encode, and the
 * status code and headers to send with it.
 *
 * @name unstable_RSCMatch
 * @category Types
 */
type RSCMatch = {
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
type DecodeActionFunction = (formData: FormData) => Promise<() => Promise<unknown>>;
/**
 * Your RSC bundler's `decodeFormState` function, used to return
 * `useActionState` state for forms submitted before JavaScript loads.
 *
 * @name unstable_DecodeFormStateFunction
 * @category Types
 */
type DecodeFormStateFunction = (result: unknown, formData: FormData) => Promise<ReactFormState | undefined>;
/**
 * Your RSC bundler's `decodeReply` function, used to decode Server Function
 * arguments.
 *
 * @name unstable_DecodeReplyFunction
 * @category Types
 */
type DecodeReplyFunction = (reply: FormData | string, options: {
  temporaryReferences: unknown;
}) => Promise<unknown[]>;
/**
 * Your RSC bundler's `loadServerAction` function, used to load a Server
 * Function by ID.
 *
 * @name unstable_LoadServerActionFunction
 * @category Types
 */
type LoadServerActionFunction = (id: string) => Promise<Function>;
type RouteDiscovery = {
  mode: "lazy";
  manifestPath?: string | undefined;
} | {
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
declare function matchRSCServerRequest({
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
  streamTimeout,
  generateResponse: encodeResponse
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
  generateResponse: (match: RSCMatch, {
    onError,
    signal,
    temporaryReferences
  }: {
    onError(error: unknown): string | undefined;
    signal: AbortSignal;
    temporaryReferences: unknown;
  }) => Response;
}): Promise<Response>;
//#endregion
export { DecodeActionFunction, DecodeFormStateFunction, DecodeReplyFunction, LoadServerActionFunction, RSCManifestPayload, RSCMatch, RSCPayload, RSCRenderPayload, RSCRouteConfig, RSCRouteConfigEntry, RSCRouteManifest, RSCRouteMatch, getRequest, matchRSCServerRequest, responseHeaders, responseStatus };