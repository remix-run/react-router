import type { History, Location, Path, To } from "./history";
import {
  Action as NavigationType,
  createLocation,
  createPath,
  createURLImpl,
  invariant,
  parsePath,
  warning,
} from "./history";
import type {
  ClientInstrumentation,
  InstrumentationMetaReceiver,
  InstrumentationResultMeta,
  InstrumentRouteFunction,
  InstrumentRouterFunction,
  ServerInstrumentation,
} from "./instrumentation";
import {
  consumeInstrumentationClientResultMetaReceiver,
  getRouteInstrumentationUpdates,
  instrumentClientSideRouter,
} from "./instrumentation";
import type {
  DataRouteMatch,
  DataRouteObject,
  DataStrategyMatch,
  RouteObject,
  DataResult,
  DataStrategyFunction,
  DataStrategyFunctionArgs,
  ErrorResult,
  FormEncType,
  FormMethod,
  HTMLFormMethod,
  DataStrategyResult,
  DataStrategyInitiator,
  MaybePromise,
  MutationFormMethod,
  RedirectResult,
  RouteData,
  RouteManifest,
  ShouldRevalidateFunctionArgs,
  Submission,
  SuccessResult,
  UIMatch,
  DataWithResponseInit,
  LoaderFunctionArgs,
  ActionFunctionArgs,
  LoaderFunction,
  ActionFunction,
  MiddlewareFunction,
  MiddlewareNextFunction,
  PatchRoutesOnNavigationFunction,
  MapRoutePropertiesFunction,
} from "./utils";
import {
  DiscoveryCancelledError,
  ErrorResponseImpl,
  ResultType,
  convertRouteMatchToUiMatch,
  convertRoutesToDataRoutes,
  createDataFunctionUrl,
  getPathContributingMatches,
  getResolveToMatches,
  isAbsoluteUrl,
  isUnsupportedLazyRouteObjectKey,
  isUnsupportedLazyRouteFunctionKey,
  isRouteErrorResponse,
  prependBasename,
  resolveTo,
  stripBasename,
  resolveMask,
  RouterContextProvider,
  getRoutePattern,
  removeDoubleSlashes,
  resolvePath,
} from "./utils";
import {
  normalizeProtocolRelativeUrl,
  PROTOCOL_RELATIVE_URL_REGEX,
} from "./url";
import type { DataRouteMatcher } from "./matcher";
import { V6RegExMatcher } from "./matcher";
import { getRoutePatternMatcher } from "./matcher-route-pattern.preload";
import {
  validateDocumentNavigationTarget,
  validateNavigationTarget,
} from "./navigation";

////////////////////////////////////////////////////////////////////////////////
//#region Types and Constants
////////////////////////////////////////////////////////////////////////////////

/**
 * A Router instance manages all navigation and data loading/mutations
 */
export interface Router {
  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Return the basename for the router
   */
  get basename(): RouterInit["basename"];

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Return the future config for the router
   */
  get future(): FutureConfig;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Return the current state of the router
   */
  get state(): RouterState;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Return the routes for this router instance
   */
  get routes(): DataRouteObject[];

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Match routes against a location using the router's configured route
   * matching implementation.
   */
  match(locationArg: Partial<Location> | string): DataRouteMatch[] | null;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Return the manifest for this router instance
   */
  get manifest(): RouteManifest;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Return the window associated with the router
   */
  get window(): RouterInit["window"];

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Initialize the router, including adding history listeners and kicking off
   * initial data fetches.  Returns a function to cleanup listeners and abort
   * any in-progress loads
   */
  initialize(): Router;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Subscribe to router.state updates
   *
   * @param fn function to call with the new state
   */
  subscribe(fn: RouterSubscriber): () => void;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Enable scroll restoration behavior in the router
   *
   * @param savedScrollPositions Object that will manage positions, in case
   *                             it's being restored from sessionStorage
   * @param getScrollPosition    Function to get the active Y scroll position
   * @param getKey               Function to get the key to use for restoration
   */
  enableScrollRestoration(
    savedScrollPositions: Record<string, number>,
    getScrollPosition: GetScrollPositionFunction,
    getKey?: GetScrollRestorationKeyFunction,
  ): () => void;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Navigate forward/backward in the history stack
   * @param to Delta to move in the history stack
   */
  navigate(to: number): Promise<void>;

  /**
   * Navigate to the given path
   * @param to Path to navigate to
   * @param opts Navigation options (method, submission, etc.)
   */
  navigate(to: To | null, opts?: RouterNavigateOptions): Promise<void>;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Trigger a fetcher load/submission
   *
   * @param key     Fetcher key
   * @param routeId Route that owns the fetcher
   * @param href    href to fetch
   * @param opts    Fetcher options, (method, submission, etc.)
   */
  fetch(
    key: string,
    routeId: string,
    href: string | null,
    opts?: RouterFetchOptions,
  ): Promise<void>;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Trigger a revalidation of all current route loaders and fetcher loads
   */
  revalidate(): Promise<void>;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Utility function to create an href for the given location
   * @param location
   */
  createHref(location: Location | URL): string;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Utility function to create a URL for the given location
   * @param location
   */
  createURL?(to: To): URL;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Utility function to URL encode a destination path according to the internal
   * history implementation
   * @param to
   */
  encodeLocation(to: To): Path;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Get/create a fetcher for the given key
   * @param key
   */
  getFetcher<TData = any>(key: string): Fetcher<TData>;

  /**
   * @internal
   * PRIVATE - DO NOT USE
   *
   * Reset the fetcher for a given key
   * @param key
   */
  resetFetcher(key: string, opts?: { reason?: unknown }): void;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Delete the fetcher for a given key
   * @param key
   */
  deleteFetcher(key: string): void;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Cleanup listeners and abort any in-progress loads
   */
  dispose(): void;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Get a navigation blocker
   * @param key The identifier for the blocker
   * @param fn The blocker function implementation
   */
  getBlocker(key: string, fn: BlockerFunction): Blocker;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Delete a navigation blocker
   * @param key The identifier for the blocker
   */
  deleteBlocker(key: string): void;

  /**
   * @private
   * PRIVATE DO NOT USE
   *
   * Patch additional children routes into an existing parent route
   * @param routeId The parent route id or a callback function accepting `patch`
   *                to perform batch patching
   * @param children The additional children routes
   * @param unstable_allowElementMutations Allow mutation or route elements on
   *                                       existing routes. Intended for RSC-usage
   *                                       only.
   */
  patchRoutes(
    routeId: string | null,
    children: RouteObject[],
    unstable_allowElementMutations?: boolean,
  ): void;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * HMR needs to pass in-flight route updates to React Router
   * TODO: Replace this with granular route update APIs (addRoute, updateRoute, deleteRoute)
   */
  _internalSetRoutes(routes: RouteObject[]): void;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Revalidate after an HMR update, calling the loaders of the given routes
   * regardless of their `shouldRevalidate`
   */
  _internalRevalidateForHMR(routeIds: Iterable<string>): Promise<void>;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Cause subscribers to re-render.  This is used to force a re-render.
   */
  _internalSetStateDoNotUseOrYouWillBreakYourApp(
    state: Partial<RouterState>,
  ): void;

  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Internal fetch AbortControllers accessed by unit tests
   */
  _internalFetchControllers: Map<string, AbortController>;
}

/**
 * State maintained internally by the router.  During a navigation, all states
 * reflect the "old" location unless otherwise noted.
 */
export interface RouterState {
  // TODO: (v9) should we consider renaming this `navigationType` to align with
  // `useNavigationType` at some point?
  /**
   * The action of the most recent navigation
   */
  historyAction: NavigationType;

  /**
   * The current location reflected by the router
   */
  location: Location;

  /**
   * The current set of route matches
   */
  matches: DataRouteMatch[];

  /**
   * Tracks whether we've completed our initial data load
   */
  initialized: boolean;

  /**
   * Tracks whether we should be rendering a HydrateFallback during hydration
   */
  renderFallback: boolean;

  /**
   * Current scroll position we should start at for a new view
   *  - number -> scroll position to restore to
   *  - false -> do not restore scroll at all (used during submissions/revalidations)
   *  - null -> don't have a saved position, scroll to hash or top of page
   */
  restoreScrollPosition: number | false | null;

  /**
   * Indicate whether this navigation should skip resetting the scroll position
   * if we are unable to restore the scroll position
   */
  preventScrollReset: boolean;

  /**
   * Tracks the state of the current navigation
   */
  navigation: Navigation;

  /**
   * Tracks any in-progress revalidations
   */
  revalidation: RevalidationState;

  /**
   * Data from the loaders for the current matches
   */
  loaderData: RouteData;

  /**
   * Data from the action for the current matches
   */
  actionData: RouteData | null;

  /**
   * Errors caught from loaders for the current matches
   */
  errors: RouteData | null;

  /**
   * Map of current fetchers
   */
  fetchers: Map<string, Fetcher>;

  /**
   * Map of current blockers
   */
  blockers: Map<string, Blocker>;
}

/**
 * Data that can be passed into hydrate a Router from SSR
 */
export type HydrationState = Partial<
  Pick<RouterState, "loaderData" | "actionData" | "errors">
>;

/**
 * Future flags to toggle new feature behavior
 */
export interface FutureConfig {
  /** @internal Enables application-controlled Framework route discovery. */
  unstable_customRouteDiscovery?: boolean;
  /** Enables route-pattern matching after calling `unstable_preloadRoutePattern()`. */
  unstable_routePatternMatching?: boolean;
}

/**
 * Initialization options for createRouter
 */
export interface RouterInit {
  routes: RouteObject[];
  history: History;
  basename?: string;
  getContext?: () => MaybePromise<RouterContextProvider>;
  instrumentations?: ClientInstrumentation[];
  mapRouteProperties?: MapRoutePropertiesFunction;
  future?: Partial<FutureConfig>;
  hydrationRouteProperties?: string[];
  hydrationData?: HydrationState;
  window?: Window;
  dataStrategy?: DataStrategyFunction;
  patchRoutesOnNavigation?: PatchRoutesOnNavigationFunction;
}

/**
 * State returned from a server-side query() call
 */
export interface StaticHandlerContext {
  basename: Router["basename"];
  location: RouterState["location"];
  matches: RouterState["matches"];
  loaderData: RouterState["loaderData"];
  actionData: RouterState["actionData"];
  errors: RouterState["errors"];
  statusCode: number;
  loaderHeaders: Record<string, Headers>;
  actionHeaders: Record<string, Headers>;
  _deepestRenderedBoundaryId?: string | null;
  /** @private */
  _match: StaticHandler["match"];
}

/**
 * A StaticHandler instance manages a singular SSR navigation/fetch event
 */
export interface StaticHandler {
  /**
   * The set of data routes managed by this handler
   */
  dataRoutes: DataRouteObject[];
  /** @private Estimated route metadata visits per regex match. */
  readonly _matchCost?: number;
  /**
   * @private
   * PRIVATE - DO NOT USE
   *
   * Match routes against a location using the handler's configured route
   * matching implementation.
   */
  match(locationArg: Partial<Location> | string): DataRouteMatch[] | null;
  /**
   * Perform a query for a given request - executing all matched route
   * loaders/actions.  Used for document requests.
   *
   * @param request The request to query
   * @param opts Optional query options
   * @param opts.dataStrategy Alternate dataStrategy implementation
   * @param opts.filterMatchesToLoad Predicate function to filter which matches should be loaded
   * @param opts.generateMiddlewareResponse To enable middleware, provide a function
   * to generate a response to bubble back up the middleware chain
   * @param opts.requestContext Context object to pass to loaders/actions
   * @param opts.skipLoaderErrorBubbling Skip loader error bubbling
   * @param opts.skipRevalidation Skip revalidation after action submission
   * @param opts.normalizePath Normalize the request path
   */
  query(
    request: Request,
    opts?: {
      requestContext?: unknown;
      filterMatchesToLoad?: (match: DataRouteMatch) => boolean;
      skipLoaderErrorBubbling?: boolean;
      skipRevalidation?: boolean;
      dataStrategy?: DataStrategyFunction<unknown>;
      generateMiddlewareResponse?: (
        query: (
          r: Request,
          args?: {
            filterMatchesToLoad?: (match: DataRouteMatch) => boolean;
          },
        ) => Promise<StaticHandlerContext | Response>,
        opts?: {
          // `query` returns an error the router caught instead of running the
          // route handlers
          isErrorRender?: boolean;
        },
      ) => MaybePromise<Response>;
      normalizePath?: (request: Request) => Path;
    },
  ): Promise<StaticHandlerContext | Response>;
  /**
   * Perform a query for a specific route.  Used for resource requests.
   *
   * @param request The request to query
   * @param opts Optional queryRoute options
   * @param opts.dataStrategy Alternate dataStrategy implementation
   * @param opts.generateMiddlewareResponse To enable middleware, provide a function
   * to generate a response to bubble back up the middleware chain
   * @param opts.requestContext Context object to pass to loaders/actions
   * @param opts.routeId The ID of the route to query
   * @param opts.normalizePath Normalize the request path

   */
  queryRoute(
    request: Request,
    opts?: {
      routeId?: string;
      requestContext?: unknown;
      dataStrategy?: DataStrategyFunction<unknown>;
      generateMiddlewareResponse?: (
        queryRoute: (r: Request) => Promise<Response>,
      ) => MaybePromise<Response>;
      normalizePath?: (request: Request) => Path;
    },
  ): Promise<any>;
}

type ViewTransitionOpts = {
  currentLocation: Location;
  nextLocation: Location;
};

/**
 * Subscriber function signature for changes to router state
 */
export interface RouterSubscriber {
  (
    state: RouterState,
    opts: {
      deletedFetchers: string[];
      newErrors: RouteData | null;
      viewTransitionOpts?: ViewTransitionOpts;
      flushSync: boolean;
    },
  ): void;
}

/**
 * Function signature for determining the key to be used in scroll restoration
 * for a given location
 */
export interface GetScrollRestorationKeyFunction {
  (location: Location, matches: UIMatch[]): string | null;
}

/**
 * Function signature for determining the current scroll position
 */
export interface GetScrollPositionFunction {
  (): number;
}

/**
 * - "route": relative to the route hierarchy so `..` means remove all segments
 * of the current route even if it has many. For example, a `route("posts/:id")`
 * would have both `:id` and `posts` removed from the url.
 * - "path": relative to the pathname so `..` means remove one segment of the
 * pathname. For example, a `route("posts/:id")` would have only `:id` removed
 * from the url.
 */
export type RelativeRoutingType = "route" | "path";

// Allowed for any navigation or fetch
type BaseNavigateOrFetchOptions = {
  preventScrollReset?: boolean;
  relative?: RelativeRoutingType;
  flushSync?: boolean;
  defaultShouldRevalidate?: boolean;
};

// Only allowed for navigations
type BaseNavigateOptions = BaseNavigateOrFetchOptions & {
  replace?: boolean;
  state?: any;
  fromRouteId?: string;
  /**
   * @deprecated Use React's `<ViewTransition>` component instead. See the
   * [migration guide](https://reactrouter.com/how-to/view-transitions).
   */
  viewTransition?: boolean;
  mask?: To;
};

// Only allowed for submission navigations
type BaseSubmissionOptions = {
  formMethod?: HTMLFormMethod;
  formEncType?: FormEncType;
} & (
  | { formData: FormData; body?: undefined }
  | { formData?: undefined; body: any }
);

/**
 * Options for a navigate() call for a normal (non-submission) navigation
 */
type LinkNavigateOptions = BaseNavigateOptions;

/**
 * Options for a navigate() call for a submission navigation
 */
type SubmissionNavigateOptions = BaseNavigateOptions & BaseSubmissionOptions;

/**
 * Options to pass to navigate() for a navigation
 */
export type RouterNavigateOptions =
  | LinkNavigateOptions
  | SubmissionNavigateOptions;

/**
 * Options for a fetch() load
 */
type LoadFetchOptions = BaseNavigateOrFetchOptions;

/**
 * Options for a fetch() submission
 */
type SubmitFetchOptions = BaseNavigateOrFetchOptions & BaseSubmissionOptions;

/**
 * Options to pass to fetch()
 */
export type RouterFetchOptions = LoadFetchOptions | SubmitFetchOptions;

/**
 * Potential states for state.navigation
 */
export type NavigationStates = {
  Idle: {
    state: "idle";
    location: undefined;
    matches: undefined;
    historyAction: undefined;
    formMethod: undefined;
    formAction: undefined;
    formEncType: undefined;
    formData: undefined;
    json: undefined;
    text: undefined;
  };
  Loading: {
    state: "loading";
    location: Location;
    matches: DataRouteMatch[];
    historyAction: NavigationType;
    formMethod: Submission["formMethod"] | undefined;
    formAction: Submission["formAction"] | undefined;
    formEncType: Submission["formEncType"] | undefined;
    formData: Submission["formData"] | undefined;
    json: Submission["json"] | undefined;
    text: Submission["text"] | undefined;
  };
  Submitting: {
    state: "submitting";
    location: Location;
    matches: DataRouteMatch[];
    historyAction: NavigationType;
    formMethod: Submission["formMethod"];
    formAction: Submission["formAction"];
    formEncType: Submission["formEncType"];
    formData: Submission["formData"];
    json: Submission["json"];
    text: Submission["text"];
  };
};

export type Navigation = NavigationStates[keyof NavigationStates];

export type RevalidationState = "idle" | "loading";

/**
 * Potential states for fetchers
 */
export type FetcherStates<TData = any> = {
  /**
   * The fetcher is not calling a loader or action
   *
   * ```tsx
   * fetcher.state === "idle"
   * ```
   */
  Idle: {
    state: "idle";
    formMethod: undefined;
    formAction: undefined;
    formEncType: undefined;
    text: undefined;
    formData: undefined;
    json: undefined;
    /**
     * If the fetcher has never been called, this will be undefined.
     */
    data: TData | undefined;
  };

  /**
   * The fetcher is loading data from a {@link LoaderFunction | loader} from a
   * call to {@link FetcherWithComponents.load | `fetcher.load`}.
   *
   * ```tsx
   * // somewhere
   * <button onClick={() => fetcher.load("/some/route") }>Load</button>
   *
   * // the state will update
   * fetcher.state === "loading"
   * ```
   */
  Loading: {
    state: "loading";
    formMethod: Submission["formMethod"] | undefined;
    formAction: Submission["formAction"] | undefined;
    formEncType: Submission["formEncType"] | undefined;
    text: Submission["text"] | undefined;
    formData: Submission["formData"] | undefined;
    json: Submission["json"] | undefined;
    data: TData | undefined;
  };

  /**
    The fetcher is submitting to a {@link LoaderFunction} (GET) or {@link ActionFunction} (POST) from a {@link FetcherWithComponents.Form | `fetcher.Form`} or {@link FetcherWithComponents.submit | `fetcher.submit`}.

    ```tsx
    // somewhere
    <input
      onChange={e => {
        fetcher.submit(event.currentTarget.form, { method: "post" });
      }}
    />

    // the state will update
    fetcher.state === "submitting"

    // and formData will be available
    fetcher.formData
    ```
   */
  Submitting: {
    state: "submitting";
    formMethod: Submission["formMethod"];
    formAction: Submission["formAction"];
    formEncType: Submission["formEncType"];
    text: Submission["text"];
    formData: Submission["formData"];
    json: Submission["json"];
    data: TData | undefined;
  };
};

export type Fetcher<TData = any> =
  FetcherStates<TData>[keyof FetcherStates<TData>];

interface BlockerBlocked {
  state: "blocked";
  reset: () => void;
  proceed: () => void;
  location: Location;
}

interface BlockerUnblocked {
  state: "unblocked";
  reset: undefined;
  proceed: undefined;
  location: undefined;
}

interface BlockerProceeding {
  state: "proceeding";
  reset: undefined;
  proceed: undefined;
  location: Location;
}

export type Blocker = BlockerUnblocked | BlockerBlocked | BlockerProceeding;

export type BlockerFunction = (args: {
  currentLocation: Location;
  nextLocation: Location;
  historyAction: NavigationType;
}) => boolean;

interface ShortCircuitable {
  /**
   * startNavigation does not need to complete the navigation because we
   * redirected or got interrupted
   */
  shortCircuited?: boolean;
}

// Track any pending errors from the action (or other pre-loader flows).
// The format is [bubbledRouteId, result, actionRouteId?]
// We should probably change this to an object now that we (optionally) track
// the original action route id so we can clear out loaderData in the right in
// processRouteLoaderData
//
type PendingActionResult =
  | [string, SuccessResult | ErrorResult]
  | [string, SuccessResult | ErrorResult, string];

interface HandleActionResult extends ShortCircuitable {
  /**
   * Route matches which may have been updated from fog of war discovery
   */
  matches?: RouterState["matches"];
  /**
   * Tuple for the returned or thrown value from the current action.  The routeId
   * is the action route for success and the bubbled boundary route for errors.
   */
  pendingActionResult?: PendingActionResult;
}

interface HandleLoadersResult extends ShortCircuitable {
  /**
   * Route matches which may have been updated from fog of war discovery
   */
  matches?: RouterState["matches"];
  /**
   * loaderData returned from the current set of loaders
   */
  loaderData?: RouterState["loaderData"];
  /**
   * errors thrown from the current set of loaders
   */
  errors?: RouterState["errors"];
  /**
   * Updated fetchers map (when stale fetch loads were aborted or redirects completed)
   */
  workingFetchers?: RouterState["fetchers"];
}

/**
 * Cached info for active fetcher.load() instances so they can participate
 * in revalidation
 */
interface FetchLoadMatch {
  routeId: string;
  path: string;
  isDiscovering: boolean;
}

/**
 * Identified fetcher.load() calls that need to be revalidated
 */
interface RevalidatingFetcher {
  key: string;
  routeId: string;
  path: string;
  match: DataRouteMatch | null;
  matches: DataStrategyMatch[] | null;
  request: Request | null;
  controller: AbortController | null;
}

const validMutationMethodsArr: MutationFormMethod[] = [
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
];
const validMutationMethods = new Set<MutationFormMethod>(
  validMutationMethodsArr,
);

const validRequestMethodsArr: FormMethod[] = [
  "GET",
  ...validMutationMethodsArr,
];
const validRequestMethods = new Set<FormMethod>(validRequestMethodsArr);

export const redirectStatusCodes = new Set([301, 302, 303, 307, 308]);
const redirectPreserveMethodStatusCodes = new Set([307, 308]);

export const IDLE_NAVIGATION: NavigationStates["Idle"] = {
  state: "idle",
  location: undefined,
  matches: undefined,
  historyAction: undefined,
  formMethod: undefined,
  formAction: undefined,
  formEncType: undefined,
  formData: undefined,
  json: undefined,
  text: undefined,
};

export const IDLE_FETCHER: FetcherStates["Idle"] = {
  state: "idle",
  data: undefined,
  formMethod: undefined,
  formAction: undefined,
  formEncType: undefined,
  formData: undefined,
  json: undefined,
  text: undefined,
};

export const IDLE_BLOCKER: BlockerUnblocked = {
  state: "unblocked",
  proceed: undefined,
  reset: undefined,
  location: undefined,
};

const TRANSITIONS_STORAGE_KEY = "remix-router-transitions";

// Flag used on new `loaderData` to indicate that we do not want to preserve
// any prior loader data from the throwing route in `mergeLoaderData`
const ResetLoaderDataSymbol = Symbol("ResetLoaderData");

//#endregion

////////////////////////////////////////////////////////////////////////////////
//#region createRouter
////////////////////////////////////////////////////////////////////////////////

export function createDataRouteMatcher(
  future: FutureConfig,
  basename: string,
): DataRouteMatcher {
  if (future.unstable_routePatternMatching) {
    let RoutePatternMatcher = getRoutePatternMatcher();
    invariant(
      RoutePatternMatcher,
      'You must call unstable_preloadRoutePattern() from "react-router/route-pattern" ' +
        "before enabling future.unstable_routePatternMatching.",
    );
    return new RoutePatternMatcher(basename);
  }
  return new V6RegExMatcher(basename);
}

/**
 * Encapsulates the stable and in-flight route trees together with their
 * pre-computed branch caches so the structures always stay in sync.
 */
class DataRoutes {
  #routes: DataRouteObject[];
  #hmrRoutes: DataRouteObject[] | undefined;
  #matcher: DataRouteMatcher;

  constructor(routes: DataRouteObject[], matcher: DataRouteMatcher) {
    this.#routes = routes;
    this.#matcher = matcher;
    this.#matcher.update(routes);
  }

  /** The stable route tree */
  get stableRoutes(): DataRouteObject[] {
    return this.#routes;
  }

  /** The in-flight route tree if one is active, otherwise the stable tree */
  get activeRoutes(): DataRouteObject[] {
    return this.#hmrRoutes ?? this.#routes;
  }

  get hasHMRRoutes(): boolean {
    return this.#hmrRoutes != null;
  }

  /** Replace the stable route tree and recompute its branches */
  setRoutes(routes: DataRouteObject[]): void {
    this.#routes = routes;
    if (!this.#hmrRoutes) {
      this.#matcher.update(routes);
    }
  }

  /** Set a new in-flight route tree and recompute its branches */
  setHmrRoutes(routes: DataRouteObject[]): void {
    this.#hmrRoutes = routes;
    this.#matcher.update(routes);
  }

  /** Commit in-flight routes/branches to the stable slot and clear in-flight */
  commitHmrRoutes(): void {
    if (this.#hmrRoutes) {
      this.#routes = this.#hmrRoutes;
      this.#hmrRoutes = undefined;
      this.#matcher.update(this.#routes);
    }
  }
}

// Current client errors keyed by the error collection committed to router state.
// A collection may also contain preserved SSR errors, which must not be reported.
// Kept independently of subscribers for RouterProvider's missed-error recovery.
export const clientErrors = new WeakMap<RouteData, RouteData | null>();

/**
 * Create a router and listen to history POP navigations
 */
export function createRouter(init: RouterInit): Router {
  const routerWindow = init.window
    ? init.window
    : typeof window !== "undefined"
      ? window
      : undefined;
  const isBrowser =
    typeof routerWindow !== "undefined" &&
    typeof routerWindow.document !== "undefined" &&
    typeof routerWindow.document.createElement !== "undefined";

  invariant(
    init.routes.length > 0,
    "You must provide a non-empty routes array to createRouter",
  );

  let hydrationRouteProperties = init.hydrationRouteProperties || [];
  let _mapRouteProperties = init.mapRouteProperties;
  let mapRouteProperties: MapRoutePropertiesFunction = _mapRouteProperties
    ? _mapRouteProperties
    : () => ({});

  // Leverage the existing mapRouteProperties logic to execute instrumentRoute
  // (if it exists) on all routes in the application
  if (init.instrumentations) {
    let instrumentations = init.instrumentations;

    mapRouteProperties = (route: DataRouteObject) => {
      return {
        ..._mapRouteProperties?.(route),
        ...getRouteInstrumentationUpdates(
          instrumentations
            .map((i) => i.route)
            .filter(Boolean) as InstrumentRouteFunction[],
          route,
        ),
      };
    };
  }

  // Config driven behavior flags
  let future: FutureConfig = {
    ...init.future,
  };

  let basename = init.basename || "/";
  if (!basename.startsWith("/")) {
    basename = `/${basename}`;
  }
  let dataRouteMatcher = createDataRouteMatcher(future, basename);

  // Routes keyed by ID
  let manifest: RouteManifest = {};
  // Route tree, in-flight variant, and their pre-computed ranked branch caches.
  // Always updated together via the Routes class to keep them in sync.
  let dataRoutes = new DataRoutes(
    convertRoutesToDataRoutes(
      init.routes,
      mapRouteProperties,
      undefined,
      manifest,
    ),
    dataRouteMatcher,
  );
  let dataStrategyImpl = init.dataStrategy || defaultDataStrategyWithMiddleware;

  // Cleanup function for history
  let unlistenHistory: (() => void) | null = null;
  // Externally-provided functions to call on all state changes
  let subscribers = new Set<RouterSubscriber>();
  // Externally-provided object to hold scroll restoration locations during routing
  let savedScrollPositions: Record<string, number> | null = null;
  // Externally-provided function to get scroll restoration keys
  let getScrollRestorationKey: GetScrollRestorationKeyFunction | null = null;
  // Externally-provided function to get current scroll position
  let getScrollPosition: GetScrollPositionFunction | null = null;
  // One-time flag to control the initial hydration scroll restoration.  Because
  // we don't get the saved positions from <ScrollRestoration /> until _after_
  // the initial render, we need to manually trigger a separate updateState to
  // send along the restoreScrollPosition
  // Set to true if we have `hydrationData` since we assume we were SSR'd and that
  // SSR did the initial scroll restoration.
  let initialScrollRestored = init.hydrationData != null;

  let initialMatches = dataRouteMatcher.match(init.history.location);
  let initialMatchesIsFOW = false;
  let initialErrors: RouteData | null = null;
  let initialized: boolean;
  let renderFallback: boolean;

  if (initialMatches == null && !init.patchRoutesOnNavigation) {
    // If we do not match a user-provided-route, fall back to the root
    // to allow the error boundary to take over
    let error = getInternalRouterError(404, {
      pathname: init.history.location.pathname,
    });
    let { matches, route } = getShortCircuitMatches(dataRoutes.activeRoutes);
    initialized = true;
    renderFallback = !initialized;
    initialMatches = matches;
    initialErrors = { [route.id]: error };
  } else {
    // In SPA apps, if the user provided a patchRoutesOnNavigation implementation and
    // our initial match is a splat route, clear them out so we run through lazy
    // discovery on hydration in case there's a more accurate lazy route match.
    // In SSR apps (with `hydrationData`), we expect that the server will send
    // up the proper matched routes so we don't want to run lazy discovery on
    // initial hydration and want to hydrate into the splat route.
    if (initialMatches && !init.hydrationData) {
      let fogOfWar = checkFogOfWar(
        initialMatches,
        init.history.location.pathname,
      );
      if (fogOfWar.active) {
        initialMatches = null;
      }
    }

    if (!initialMatches) {
      initialized = false;
      renderFallback = !initialized;
      initialMatches = [];

      // If partial hydration and fog of war is enabled, we will be running
      // `patchRoutesOnNavigation` during hydration so include any partial matches as
      // the initial matches so we can properly render `HydrateFallback`'s
      let fogOfWar = checkFogOfWar(null, init.history.location.pathname);
      if (fogOfWar.active && fogOfWar.matches) {
        initialMatchesIsFOW = true;
        initialMatches = fogOfWar.matches;
      }
    } else if (initialMatches.some((m) => m.route.lazy)) {
      // All initialMatches need to be loaded before we're ready.  If we have lazy
      // functions around still then we'll need to run them in initialize()
      initialized = false;
      renderFallback = !initialized;
    } else if (
      !initialMatches.some((m) => routeHasLoaderOrMiddleware(m.route))
    ) {
      // If we've got no loaders or middleware to run, then we're good to go
      initialized = true;
      renderFallback = !initialized;
    } else {
      // With "partial hydration", we're initialized so long as we were
      // provided with hydrationData for every route with a loader, and no loaders
      // were marked for explicit hydration
      let loaderData = init.hydrationData
        ? init.hydrationData.loaderData
        : null;
      let errors = init.hydrationData ? init.hydrationData.errors : null;
      let relevantMatches = initialMatches;

      // If errors exist, don't consider routes below the boundary
      if (errors) {
        let idx = initialMatches.findIndex(
          (m) => errors![m.route.id] !== undefined,
        );
        relevantMatches = relevantMatches.slice(0, idx + 1);
      }

      // Toggle renderFallback based on per-route values
      // Using a `.forEach` is important instead of something like an `.every`
      // here because we need to evaluate renderFallback for all matches
      renderFallback = false;
      initialized = true;
      relevantMatches.forEach((m) => {
        let status = getRouteHydrationStatus(m.route, loaderData, errors);
        renderFallback = renderFallback || status.renderFallback;
        initialized = initialized && !status.shouldLoad;
      });
    }
  }

  let router: Router;
  let state: RouterState = {
    historyAction: init.history.action,
    location: init.history.location,
    matches: initialMatches,
    initialized,
    renderFallback,
    navigation: IDLE_NAVIGATION,
    // Don't restore on initial updateState() if we were SSR'd
    restoreScrollPosition: init.hydrationData != null ? false : null,
    preventScrollReset: false,
    revalidation: "idle",
    loaderData: (init.hydrationData && init.hydrationData.loaderData) || {},
    actionData: (init.hydrationData && init.hydrationData.actionData) || null,
    errors: (init.hydrationData && init.hydrationData.errors) || initialErrors,
    fetchers: new Map(),
    blockers: new Map(),
  };

  // -- Stateful internal variables to manage navigations --
  // Current navigation in progress (to be committed in completeNavigation)
  let pendingAction: NavigationType = NavigationType.Pop;
  // The latest action's commit data, without data preserved for the loading UI.
  let pendingActionData: RouterState["actionData"] | undefined;
  // Distance from the committed UI while one or more POPs are pending.
  let pendingPopstateDelta = 0;
  let pendingDiscoveryCancellation: Promise<void> | undefined;

  // Deferred to use for tracking popstate navigations
  let pendingPopstateNavigationDfd: ReturnType<
    typeof createDeferred<void>
  > | null = null;

  // Should the current navigation prevent the scroll reset if scroll cannot
  // be restored?
  let pendingPreventScrollReset = false;

  // AbortController for the active navigation
  let pendingNavigationController: AbortController | null;

  // Should the current navigation enable document.startViewTransition?
  let pendingViewTransitionEnabled = false;

  // Store applied view transitions so we can apply them on POP
  let appliedViewTransitions: Map<string, Set<string>> = new Map<
    string,
    Set<string>
  >();

  // Cleanup function for persisting applied transitions to sessionStorage
  let removePageHideEventListener: (() => void) | null = null;

  // We use this to avoid touching history in completeNavigation if a
  // revalidation is entirely uninterrupted
  let isUninterruptedRevalidation = false;

  // Use this internal flag to force revalidation of all loaders:
  //  - submissions (completed or interrupted)
  //  - useRevalidator()
  //  - X-Remix-Revalidate (from redirect)
  let isRevalidationRequired = false;

  // Use this internal array to capture fetcher loads that were cancelled by an
  // action navigation and require revalidation
  let cancelledFetcherLoads: Set<string> = new Set();

  // AbortControllers for any in-flight fetchers
  let fetchControllers = new Map<string, AbortController>();

  // Track loads based on the order in which they started
  let incrementingLoadId = 0;

  // Track the outstanding pending navigation data load to be compared against
  // the globally incrementing load when a fetcher load lands after a completed
  // navigation
  let pendingNavigationLoadId = -1;
  // The signal of a navigation whose loader phase is awaiting lazy route
  // discovery. Its matches are not known yet, so fetcher action revalidation
  // must not match or complete it until discovery finishes.
  let pendingNavigationDiscoverySignal: AbortSignal | null = null;

  // Snapshots of `state.loaderData` captured by pending navigations and
  // takeover-eligible fetcher revalidations so reused data dropped by a
  // concurrent fetcher error can be restored at commit, while still honoring
  // intentional removals (such as RSC `_elementSkipped`).
  let pendingReusedLoaderData = new Set<RouteData>();

  // Fetchers that triggered data reloads as a result of their actions
  let fetchReloadIds = new Map<string, number>();

  // Fetchers that triggered redirect navigations
  let fetchRedirectIds = new Set<string>();

  // Most recent href/match for fetcher.load calls for fetchers
  let fetchLoadMatches = new Map<string, FetchLoadMatch>();

  // Ref-count mounted fetchers so we know when it's ok to clean them up
  let activeFetchers = new Map<string, number>();

  // Fetchers queued for deletion because they've been removed from the UI.
  // These will be officially deleted after they return to idle
  let fetchersQueuedForDeletion = new Set<string>();

  // Store blocker functions in a separate Map outside of router state since
  // we don't need to update UI state if they change
  let blockerFunctions = new Map<string, BlockerFunction>();

  // Flag to ignore the next history update, so we can revert the URL change on
  // a POP navigation that was blocked by the user without touching router state
  let unblockBlockerHistoryUpdate: (() => void) | undefined = undefined;

  // Routes an in-flight HMR revalidation calls regardless of `shouldRevalidate`.
  // Cleared when that revalidation completes or another navigation starts.
  let pendingHmrRouteIds: Set<string> | null = null;

  // Revalidation deferred to be resolved next time we land through completeNavigation
  let pendingRevalidationDfd: ReturnType<typeof createDeferred<void>> | null =
    null;

  // Initialize the router, all side effects should be kicked off from here.
  // Implemented as a Fluent API for ease of:
  //   let router = createRouter(init).initialize();
  function initialize() {
    // If history informs us of a POP navigation, start the navigation but do not update
    // state.  We'll update our own state once the navigation completes
    unlistenHistory = init.history.listen(
      ({ action: historyAction, location, delta }) => {
        // Ignore this event if it was just us resetting the URL from a
        // blocked or canceled POP navigation
        if (unblockBlockerHistoryUpdate) {
          unblockBlockerHistoryUpdate();
          unblockBlockerHistoryUpdate = undefined;
          return;
        }

        warning(
          blockerFunctions.size === 0 || delta != null,
          "You are trying to use a blocker on a POP navigation to a location " +
            "that was not created by @remix-run/router. This will fail silently in " +
            "production. This can happen if you are navigating outside the router " +
            "via `window.history.pushState`/`window.location.hash` instead of using " +
            "router navigation APIs.  This can also happen if you are using " +
            "createHashRouter and the user manually changes the URL.",
        );

        let blockerKey = shouldBlockNavigation({
          currentLocation: state.location,
          nextLocation: location,
          historyAction,
        });

        if (blockerKey && delta != null) {
          // Restore the URL to match the current UI, but don't update router state
          let nextHistoryUpdatePromise = new Promise<void>((resolve) => {
            unblockBlockerHistoryUpdate = resolve;
          });
          init.history.go(delta * -1);

          // Put the blocker into a blocked state
          updateBlocker(blockerKey, {
            state: "blocked",
            location,
            proceed() {
              updateBlocker(blockerKey!, {
                state: "proceeding",
                proceed: undefined,
                reset: undefined,
                location,
              });
              // Re-do the same POP navigation we just blocked, after the url
              // restoration is also complete.  See:
              // https://github.com/remix-run/react-router/issues/11613
              nextHistoryUpdatePromise.then(() => init.history.go(delta));
            },
            reset() {
              let blockers = new Map(state.blockers);
              blockers.set(blockerKey!, IDLE_BLOCKER);
              updateState({ blockers });
            },
          });

          // Resolve the promise for the blocked popstate
          pendingPopstateNavigationDfd?.resolve();
          pendingPopstateNavigationDfd = null;

          return;
        }

        if (future.unstable_customRouteDiscovery) {
          pendingPopstateDelta += delta || 0;
        }
        return startNavigation(historyAction, location);
      },
    );

    if (isBrowser) {
      // FIXME: This feels gross.  How can we cleanup the lines between
      // scrollRestoration/appliedTransitions persistence?
      restoreAppliedTransitions(routerWindow, appliedViewTransitions);
      let _saveAppliedTransitions = () =>
        persistAppliedTransitions(routerWindow, appliedViewTransitions);
      routerWindow.addEventListener("pagehide", _saveAppliedTransitions);
      removePageHideEventListener = () =>
        routerWindow.removeEventListener("pagehide", _saveAppliedTransitions);
    }

    // Kick off initial data load if needed.  Use Pop to avoid modifying history
    // Note we don't do any handling of lazy here.  For SPA's it'll get handled
    // in the normal navigation flow.  For SSR it's expected that lazy modules are
    // resolved prior to router creation since we can't go into a fallback
    // UI for SSR'd apps
    if (!state.initialized) {
      startNavigation(NavigationType.Pop, state.location, {
        initialHydration: true,
      });
    }

    return router;
  }

  // Clean up a router and it's side effects
  function dispose() {
    if (unlistenHistory) {
      unlistenHistory();
    }
    if (removePageHideEventListener) {
      removePageHideEventListener();
    }
    subscribers.clear();
    pendingReusedLoaderData.clear();
    pendingNavigationController && pendingNavigationController.abort();
    state.fetchers.forEach((_, key) => deleteFetcher(state.fetchers, key));
    state.blockers.forEach((_, key) => deleteBlocker(key));
  }

  // Subscribe to state updates for the router
  function subscribe(fn: RouterSubscriber) {
    subscribers.add(fn);
    return () => subscribers.delete(fn);
  }

  // Update our state and notify the calling context of the change
  function updateState(
    newState: Partial<RouterState>,
    opts: {
      flushSync?: boolean;
      viewTransitionOpts?: ViewTransitionOpts;
    } = {},
  ): void {
    let newErrors = newState.errors ?? null;
    let cachedErrors = newErrors ? clientErrors.get(newErrors) : undefined;
    if (cachedErrors !== undefined) {
      newErrors = cachedErrors;
    }
    if (newState.errors !== undefined || newState.initialized) {
      // A later navigation or error update supersedes the previous errors.
      if (state.errors) {
        clientErrors.delete(state.errors);
      }
      if (newState.errors) {
        clientErrors.set(newState.errors, newErrors);
      }
    }

    // We may have patched routes during the navigation and if so we need to
    // get references to the latest elements here
    if (newState.matches) {
      newState.matches = newState.matches.map((m) => {
        let route = manifest[m.route.id] as RouteObject | undefined;
        if (!route) {
          return m;
        }
        let matchRoute = m.route as RouteObject;
        if (
          matchRoute.element !== route.element ||
          matchRoute.errorElement !== route.errorElement ||
          matchRoute.hydrateFallbackElement !== route.hydrateFallbackElement
        ) {
          return {
            ...m,
            route: route as DataRouteObject,
          };
        }
        return m;
      });
    }

    state = {
      ...state,
      ...newState,
    };

    // Cleanup for all fetchers that have returned to idle since we only
    // care about in-flight fetchers
    // - If it's been unmounted then we can completely delete it
    // - If it's still mounted we can remove it from `state.fetchers`, but we
    //   need to keep it around in things like `fetchLoadMatches`, etc. since
    //   it may be called again
    let unmountedFetchers: string[] = [];
    let mountedFetchers: string[] = [];

    state.fetchers.forEach((fetcher, key) => {
      if (fetcher.state === "idle") {
        if (fetchersQueuedForDeletion.has(key)) {
          unmountedFetchers.push(key);
        } else {
          mountedFetchers.push(key);
        }
      }
    });

    // Delete any other `idle` fetchers unmounted in the UI that were previously
    // removed from state.fetchers.  Check `fetchControllers` in case this
    // fetcher is actively revalidating and we want to let that finish
    fetchersQueuedForDeletion.forEach((key) => {
      if (!state.fetchers.has(key) && !fetchControllers.has(key)) {
        unmountedFetchers.push(key);
      }
    });

    // Iterate over a local copy so that if flushSync is used and we end up
    // removing and adding a new subscriber due to the useCallback dependencies,
    // we don't get ourselves into a loop calling the new subscriber immediately
    [...subscribers].forEach((subscriber) =>
      subscriber(state, {
        deletedFetchers: unmountedFetchers,
        newErrors,
        viewTransitionOpts: opts.viewTransitionOpts,
        flushSync: opts.flushSync === true,
      }),
    );

    // Cleanup after subscribers have been called.  Unmounted fetchers are fully
    // removed; mounted idle fetchers are removed from state.fetchers only (they
    // stay in fetchLoadMatches etc. in case they're re-used).
    unmountedFetchers.forEach((key) => deleteFetcher(state.fetchers, key));
    mountedFetchers.forEach((key) => state.fetchers.delete(key));
  }

  // Complete a navigation returning the state.navigation back to the IDLE_NAVIGATION
  // and setting state.[historyAction/location/matches] to the new route.
  // - Location is a required param
  // - Navigation will always be set to IDLE_NAVIGATION
  // - Can pass any other state in newState
  function completeNavigation(
    location: Location,
    newState: Partial<Omit<RouterState, "action" | "location" | "navigation">>,
    { flushSync }: { flushSync?: boolean } = {},
  ): void {
    // Deduce if we're in a loading/actionReload state:
    // - We have committed actionData in the store
    // - The current navigation was a mutation submission
    // - We're past the submitting state and into the loading state
    // - The location being loaded is not the result of a redirect
    let isActionReload =
      state.actionData != null &&
      state.navigation.formMethod != null &&
      isMutationMethod(state.navigation.formMethod) &&
      state.navigation.state === "loading" &&
      location.state?._isRedirect !== true;

    let actionDataForCommit =
      newState.actionData || (isActionReload ? pendingActionData : undefined);
    let actionData: RouteData | null;
    if (actionDataForCommit) {
      if (Object.keys(actionDataForCommit).length > 0) {
        actionData = actionDataForCommit;
      } else {
        // Empty actionData -> clear prior actionData due to an action error
        actionData = null;
      }
    } else {
      // Clear actionData when this navigation has no action result to commit.
      actionData = null;
    }

    // Always preserve any existing loaderData from re-used routes
    let loaderData = newState.loaderData
      ? mergeLoaderData(
          state.loaderData,
          newState.loaderData,
          newState.matches || [],
          newState.errors,
        )
      : state.loaderData;

    // On a successful navigation we can assume we got through all blockers
    // so we can start fresh.  A revalidation is not a navigation, so it must
    // leave any active blocker untouched.
    let blockers = state.blockers;
    if (blockers.size > 0 && !isUninterruptedRevalidation) {
      blockers = new Map(blockers);
      blockers.forEach((_, k) => blockers.set(k, IDLE_BLOCKER));
    }

    // Don't restore on router.revalidate()
    let restoreScrollPosition = isUninterruptedRevalidation
      ? false
      : getSavedScrollPosition(location, newState.matches || state.matches);

    // Always respect the user flag.  Otherwise don't reset on mutation
    // submission navigations unless they redirect
    let preventScrollReset =
      pendingPreventScrollReset === true ||
      (state.navigation.formMethod != null &&
        isMutationMethod(state.navigation.formMethod) &&
        location.state?._isRedirect !== true);

    // Commit any in-flight routes at the end of the HMR revalidation "navigation"
    dataRoutes.commitHmrRoutes();

    if (isUninterruptedRevalidation) {
      // If this was an uninterrupted revalidation then do not touch history
    } else if (pendingAction === NavigationType.Pop) {
      // Do nothing for POP - URL has already been updated
    } else if (pendingAction === NavigationType.Push) {
      init.history.push(location, location.state);
    } else if (pendingAction === NavigationType.Replace) {
      init.history.replace(location, location.state);
    }

    let viewTransitionOpts: ViewTransitionOpts | undefined;

    // On POP, enable transitions if they were enabled on the original navigation.
    // Initial hydration reuses the current location. Compare locations instead
    // of state.initialized because a real POP can interrupt pending hydration.
    if (
      pendingAction === NavigationType.Pop &&
      !isUninterruptedRevalidation &&
      location !== state.location
    ) {
      // Forward takes precedence so they behave like the original navigation
      let priorPaths = appliedViewTransitions.get(state.location.pathname);
      if (priorPaths && priorPaths.has(location.pathname)) {
        viewTransitionOpts = {
          currentLocation: state.location,
          nextLocation: location,
        };
      } else if (appliedViewTransitions.has(location.pathname)) {
        // If we don't have a previous forward nav, assume we're popping back to
        // the new location and enable if that location previously enabled
        viewTransitionOpts = {
          currentLocation: location,
          nextLocation: state.location,
        };
      }
    } else if (pendingViewTransitionEnabled) {
      // Store the applied transition on PUSH/REPLACE
      let toPaths = appliedViewTransitions.get(state.location.pathname);
      if (toPaths) {
        toPaths.add(location.pathname);
      } else {
        toPaths = new Set<string>([location.pathname]);
        appliedViewTransitions.set(state.location.pathname, toPaths);
      }
      viewTransitionOpts = {
        currentLocation: state.location,
        nextLocation: location,
      };
    }

    updateState(
      {
        ...newState, // matches, errors, fetchers go through as-is
        actionData,
        loaderData,
        historyAction: pendingAction,
        location,
        initialized: true,
        renderFallback: false,
        navigation: IDLE_NAVIGATION,
        revalidation: "idle",
        restoreScrollPosition,
        preventScrollReset,
        blockers,
      },
      {
        viewTransitionOpts,
        flushSync: flushSync === true,
      },
    );

    resetPendingNavigation();
    pendingPopstateNavigationDfd?.resolve();
    pendingPopstateNavigationDfd = null;
    pendingRevalidationDfd?.resolve();
    pendingRevalidationDfd = null;
  }

  function resetPendingNavigation() {
    pendingPopstateDelta = 0;
    pendingAction = NavigationType.Pop;
    pendingActionData = undefined;
    pendingPreventScrollReset = false;
    pendingViewTransitionEnabled = false;
    isUninterruptedRevalidation = false;
    pendingHmrRouteIds = null;
    // An older navigation must not clear a newer fetcher's revalidation.
    isRevalidationRequired = fetchReloadIds.size > 0;
  }

  // Trigger a navigation event, which can either be a numerical POP or a PUSH
  // replace with an optional submission
  async function navigate(
    to: number | To | null,
    opts?: RouterNavigateOptions,
  ) {
    if (pendingDiscoveryCancellation) await pendingDiscoveryCancellation;
    // If another popstate is pending and we're about to interrupt it, resolve
    // the promise since we'll never reach completeNavigation for *that* popstate
    pendingPopstateNavigationDfd?.resolve();
    pendingPopstateNavigationDfd = null;

    if (typeof to === "number") {
      // Track this popstate with a deferred so we can expose the promise back
      // out through useNNavigate.  This will be resolved in one of the following
      // places:
      //  - completeNavigation if we are not interrupted
      //  - history listener if this navigation is blocked
      //  - this function if another navigation is triggered that interrupts us
      //  - startRedirectNavigation if we are interrupted by a fetcher-driven
      //    redirect
      if (!pendingPopstateNavigationDfd) {
        pendingPopstateNavigationDfd = createDeferred<void>();
      }

      let promise = pendingPopstateNavigationDfd.promise;
      init.history.go(to);

      // Use a local copy here because memory router popstates can be fully synchronous
      // so it's possible completeNavigation has already cleared out the pending
      // variable by now
      return promise;
    }

    // Consume this immediately before any async work kicks off so it doesn't stick
    // around for subsequent interrupting navigations
    let instrumentationNavigateMetaReceiver =
      consumeInstrumentationClientResultMetaReceiver(router);

    let normalizedPath = normalizeTo(
      state.location,
      state.matches,
      basename,
      to,
      opts?.fromRouteId,
      opts?.relative,
    );
    let { path, submission, error } = normalizeNavigateOptions(
      false,
      normalizedPath,
      opts,
    );

    // If mask is provided, normalize and create a separate path for the router
    let maskPath: Path | undefined;
    if (opts?.mask) {
      maskPath = normalizeMask(opts.mask, state.location.mask, basename);

      validateNavigationTarget(
        typeof opts.mask === "string" ? opts.mask : createPath(opts.mask),
        createPath(maskPath),
        init.history.createURL("/"),
        "reject",
      );
    }

    let currentLocation = state.location;
    let nextLocation = createLocation(
      currentLocation,
      path,
      opts && opts.state,
      undefined,
      maskPath,
    );

    // When using navigate as a PUSH/REPLACE we aren't reading an already-encoded
    // URL from window.location, so we need to encode it here so the behavior
    // remains the same as POP and non-data-router usages.  new URL() does all
    // the same encoding we'd get from a history.pushState/window.location read
    // without having to touch history
    nextLocation = {
      ...nextLocation,
      ...init.history.encodeLocation(nextLocation),
    };

    validateNavigationTarget(
      to == null
        ? init.history.createHref(state.location)
        : typeof to === "string"
          ? to
          : createPath(to),
      init.history.createHref(nextLocation.mask || nextLocation),
      init.history.createURL("/"),
      "reject",
    );

    let userReplace = opts && opts.replace != null ? opts.replace : undefined;

    let historyAction = NavigationType.Push;
    let currentPath = state.location.pathname + state.location.search;

    if (userReplace === true) {
      historyAction = NavigationType.Replace;
    } else if (userReplace === false) {
      // no-op
    } else if (
      submission != null &&
      isMutationMethod(submission.formMethod) &&
      (submission.formAction === currentPath ||
        nextLocation.pathname + nextLocation.search === currentPath)
    ) {
      // By default on submissions to the current location we REPLACE so that
      // users don't have to double-click the back button to get to the prior
      // location.  `formAction` is the target as written (e.g. `/café`) and
      // matches a current location that was loaded as written, while
      // `nextLocation` is the location this navigation records, already
      // encoded by the history.  If the user redirects to a different location
      // from the action/loader this will be ignored and the redirect will be a
      // PUSH
      historyAction = NavigationType.Replace;
    }

    let preventScrollReset =
      opts && "preventScrollReset" in opts
        ? opts.preventScrollReset === true
        : undefined;

    let flushSync = (opts && opts.flushSync) === true;

    let blockerKey = shouldBlockNavigation({
      currentLocation,
      nextLocation,
      historyAction,
    });

    if (blockerKey) {
      // Put the blocker into a blocked state
      updateBlocker(blockerKey, {
        state: "blocked",
        location: nextLocation,
        proceed() {
          updateBlocker(blockerKey!, {
            state: "proceeding",
            proceed: undefined,
            reset: undefined,
            location: nextLocation,
          });
          // Send the same navigation through
          navigate(to, opts);
        },
        reset() {
          let blockers = new Map(state.blockers);
          blockers.set(blockerKey!, IDLE_BLOCKER);
          updateState({ blockers });
        },
      });
      return;
    }

    await startNavigation(historyAction, nextLocation, {
      submission,
      // Send through the formData serialization error if we have one so we can
      // render at the right error boundary after we match routes
      pendingError: error,
      preventScrollReset,
      replace: opts && opts.replace,
      enableViewTransition: opts && opts.viewTransition,
      flushSync,
      callSiteDefaultShouldRevalidate: opts && opts.defaultShouldRevalidate,
      instrumentationNavigateMetaReceiver,
    });
  }

  // Revalidate all current loaders.  If a navigation is in progress or if this
  // is interrupted by a navigation, allow this to "succeed" by calling all
  // loaders during the next loader round
  function revalidate(): Promise<void> {
    if (pendingDiscoveryCancellation)
      return pendingDiscoveryCancellation.then(revalidate);
    return revalidateImpl();
  }

  function _internalRevalidateForHMR(
    routeIds: Iterable<string>,
  ): Promise<void> {
    // Wait for any pending discovery cancellation first, since a navigation
    // that starts in the meantime clears `pendingHmrRouteIds`
    if (pendingDiscoveryCancellation) {
      return pendingDiscoveryCancellation.then(() =>
        _internalRevalidateForHMR(routeIds),
      );
    }
    // Keep the routes of an in-flight HMR revalidation that this interrupts
    pendingHmrRouteIds = new Set([...(pendingHmrRouteIds ?? []), ...routeIds]);
    return revalidateImpl(pendingHmrRouteIds);
  }

  function revalidateImpl(hmrRouteIds?: Set<string>): Promise<void> {
    // We can't just return the promise from `startNavigation` because that
    // navigation may be interrupted and our revalidation wouldn't be finished
    // until the _next_ navigation completes.  Instead we just track via a
    // deferred and resolve it the next time we run through `completeNavigation`
    // This is different than navigations which will settle if interrupted
    // because the navigation to a specific location is no longer relevant.
    // Revalidations are location-independent and will settle whenever we land
    // on our final location
    if (!pendingRevalidationDfd) {
      pendingRevalidationDfd = createDeferred<void>();
    }

    interruptActiveLoads();
    updateState({ revalidation: "loading" });

    // Capture this here for the edge-case that we have a fully synchronous
    // startNavigation which would resolve and null out pendingRevalidationDfd
    // before we return from this function
    let promise = pendingRevalidationDfd.promise;

    // If we're currently submitting an action, we don't need to start a new
    // navigation, we'll just let the follow up loader execution call all loaders
    if (state.navigation.state === "submitting") {
      return promise;
    }

    // If we're currently in an idle state, start a new navigation for the current
    // action/location and mark it as uninterrupted, which will skip the history
    // update in completeNavigation
    if (state.navigation.state === "idle") {
      startNavigation(state.historyAction, state.location, {
        startUninterruptedRevalidation: true,
        dataStrategyInitiator: "revalidation",
        hmrRouteIds,
      });
      return promise;
    }

    // Otherwise, if we're currently in a loading state, just start a new
    // navigation to the navigation.location but do not trigger an uninterrupted
    // revalidation so that history correctly updates once the navigation completes
    startNavigation(
      pendingAction || state.historyAction,
      state.navigation.location,
      {
        overrideNavigation: state.navigation,
        dataStrategyInitiator: "revalidation",
        // Proxy through any rending view transition
        enableViewTransition: pendingViewTransitionEnabled === true,
        hmrRouteIds,
      },
    );
    return promise;
  }

  // Start a navigation to the given action/location.  Can optionally provide a
  // overrideNavigation which will override the normalLoad in the case of a redirect
  // navigation
  async function startNavigation(
    historyAction: NavigationType,
    location: Location,
    opts?: {
      initialHydration?: boolean;
      submission?: Submission;
      fetcherSubmission?: Submission;
      overrideNavigation?: Omit<
        NavigationStates["Loading"],
        "matches" | "historyAction"
      >;
      pendingError?: ErrorResponseImpl;
      startUninterruptedRevalidation?: boolean;
      preventScrollReset?: boolean;
      replace?: boolean;
      enableViewTransition?: boolean;
      flushSync?: boolean;
      callSiteDefaultShouldRevalidate?: boolean;
      instrumentationNavigateMetaReceiver?: InstrumentationMetaReceiver;
      dataStrategyInitiator?: DataStrategyInitiator;
      hmrRouteIds?: Set<string>;
    },
  ): Promise<void> {
    if (pendingDiscoveryCancellation) await pendingDiscoveryCancellation;
    // Other navigations don't call HMR routes regardless of `shouldRevalidate`
    if (!opts?.hmrRouteIds) {
      pendingHmrRouteIds = null;
    }
    // Abort any in-progress navigations and start a new one. Unset any ongoing
    // uninterrupted revalidations unless told otherwise, since we want this
    // new navigation to update history normally
    pendingNavigationController && pendingNavigationController.abort();
    pendingNavigationController = null;
    pendingAction = historyAction;
    if (!opts?.overrideNavigation) {
      pendingActionData = undefined;
    }
    isUninterruptedRevalidation =
      (opts && opts.startUninterruptedRevalidation) === true;

    // Save the current scroll position every time we start a new navigation,
    // and track whether we should reset scroll on completion
    saveScrollPosition(state.location, state.matches);
    pendingPreventScrollReset = (opts && opts.preventScrollReset) === true;

    pendingViewTransitionEnabled = (opts && opts.enableViewTransition) === true;

    let matches =
      opts?.initialHydration &&
      state.matches &&
      state.matches.length > 0 &&
      !initialMatchesIsFOW
        ? // `matchRoutes()` has already been called if we're in here via `router.initialize()`
          state.matches
        : dataRouteMatcher.match(location);
    let flushSync = (opts && opts.flushSync) === true;

    // Short circuit if it's only a hash change and not a revalidation or
    // mutation submission.
    //
    // Ignore on initial page loads because since the initial hydration will always
    // be "same hash".  For example, on /page#hash and submit a <Form method="post">
    // which will default to a navigation to /page
    if (
      matches &&
      state.initialized &&
      !isRevalidationRequired &&
      isHashChangeOnly(state.location, location) &&
      !(opts && opts.submission && isMutationMethod(opts.submission.formMethod))
    ) {
      completeNavigation(location, { matches }, { flushSync });
      return;
    }

    let fogOfWar = checkFogOfWar(matches, location.pathname);
    if (fogOfWar.active && fogOfWar.matches) {
      matches = fogOfWar.matches;
    }

    if (opts?.instrumentationNavigateMetaReceiver) {
      let meta = getInstrumentationNavigateMeta(
        init.history,
        location,
        matches,
      );
      opts.instrumentationNavigateMetaReceiver(meta);
    }

    // Short circuit with a 404 on the root error boundary if we match nothing
    if (!matches) {
      let { error, notFoundMatches, route } = handleNavigational404(
        location.pathname,
      );
      completeNavigation(
        location,
        {
          matches: notFoundMatches,
          loaderData: {},
          errors: {
            [route.id]: error,
          },
        },
        { flushSync },
      );
      return;
    }

    let loadingNavigation: Navigation | undefined =
      opts && opts.overrideNavigation
        ? {
            ...opts.overrideNavigation,
            matches,
            historyAction,
          }
        : undefined;

    // Create a controller/Request for this navigation
    pendingNavigationController = new AbortController();
    let request = createClientSideRequest(
      init.history,
      location,
      pendingNavigationController.signal,
      opts && opts.submission,
    );
    let dataStrategyInitiator: DataStrategyInitiator = opts?.initialHydration
      ? "initialization"
      : (opts?.dataStrategyInitiator ?? "navigation");
    // Create a new context per navigation
    let scopedContext = init.getContext
      ? await init.getContext()
      : new RouterContextProvider();
    if (request.signal.aborted) {
      return;
    }
    let pendingActionResult: PendingActionResult | undefined;

    if (opts && opts.pendingError) {
      // If we have a pendingError, it means the user attempted a GET submission
      // with binary FormData so assign here and skip to handleLoaders.  That
      // way we handle calling loaders above the boundary etc.  It's not really
      // different from an actionError in that sense.
      pendingActionResult = [
        findNearestBoundary(matches).route.id,
        { type: ResultType.error, error: opts.pendingError },
      ];
    } else if (
      opts &&
      opts.submission &&
      isMutationMethod(opts.submission.formMethod)
    ) {
      // Call action if we received an action submission
      let actionResult = await handleAction(
        request,
        dataStrategyInitiator,
        location,
        opts.submission,
        matches,
        historyAction,
        scopedContext,
        fogOfWar.active,
        opts && opts.initialHydration === true,
        { replace: opts.replace, flushSync },
      );

      if (actionResult.shortCircuited) {
        return;
      }

      // If we received a 404 from handleAction, it's because we couldn't lazily
      // discover the destination route so we don't want to call loaders
      if (actionResult.pendingActionResult) {
        let [routeId, result] = actionResult.pendingActionResult;
        if (
          isErrorResult(result) &&
          isRouteErrorResponse(result.error) &&
          result.error.status === 404
        ) {
          pendingNavigationController = null;

          completeNavigation(location, {
            matches: actionResult.matches,
            loaderData: {},
            errors: {
              [routeId]: result.error,
            },
          });
          return;
        }
      }

      matches = actionResult.matches || matches;
      pendingActionResult = actionResult.pendingActionResult;
      historyAction = pendingAction;
      loadingNavigation = getLoadingNavigation(
        location,
        matches,
        historyAction,
        opts.submission,
      );
      flushSync = false;
      // No need to do fog of war matching again on loader execution
      fogOfWar.active = false;

      // Create a GET request for the loaders
      request = createClientSideRequest(
        init.history,
        request.url,
        request.signal,
      );
    }

    if (pendingActionResult) {
      pendingActionData =
        getActionDataForCommit(pendingActionResult).actionData;
    }

    // Call loaders
    let {
      shortCircuited,
      matches: updatedMatches,
      loaderData,
      errors,
      workingFetchers,
    } = await handleLoaders(
      request,
      dataStrategyInitiator,
      location,
      matches,
      historyAction,
      scopedContext,
      fogOfWar.active,
      loadingNavigation,
      opts && opts.submission,
      opts && opts.fetcherSubmission,
      opts && opts.replace,
      opts && opts.initialHydration === true,
      flushSync,
      pendingActionResult,
      opts && opts.callSiteDefaultShouldRevalidate,
      opts && opts.hmrRouteIds,
    );

    if (shortCircuited) {
      return;
    }

    // Clean up now that the action/loaders have completed.  Don't clean up if
    // we short circuited because pendingNavigationController will have already
    // been assigned to a new controller for the next navigation
    pendingNavigationController = null;

    completeNavigation(location, {
      matches: updatedMatches || matches,
      ...getActionDataForCommit(pendingActionResult),
      loaderData,
      errors,
      ...(workingFetchers ? { fetchers: workingFetchers } : {}),
    });
  }

  function cancelDiscoveryNavigation() {
    // Install the gate before notifying subscribers, which may start new work.
    let cancellation = createDeferred<void>();
    pendingDiscoveryCancellation = cancellation.promise;
    let delta = pendingPopstateDelta;
    let popstateNavigationDfd = pendingPopstateNavigationDfd;
    pendingPopstateNavigationDfd = null;

    // Settle router state synchronously. An independent fetcher finishing during
    // POP restoration must not mistake this for a navigation it can complete.
    pendingNavigationController?.abort();
    pendingNavigationController = null;
    resetPendingNavigation();
    pendingRevalidationDfd?.resolve();
    pendingRevalidationDfd = null;
    let blockers = new Map(state.blockers);
    blockers.forEach((blocker, key) => {
      if (blocker.state === "proceeding") blockers.set(key, IDLE_BLOCKER);
    });
    let fetchers = new Map(state.fetchers);
    let didUpdateFetchers = markFetchRedirectsDone(fetchers);
    // Cancel pending revalidation along with the navigation. Settle fetcher
    // loads it interrupted or left waiting for a redirect, while preserving
    // independently running requests and the currently displayed data.
    fetchers.forEach((fetcher, key) => {
      if (fetcher.state === "loading" && !fetchControllers.has(key)) {
        fetchers.set(key, getDoneFetcher(fetcher.data));
        didUpdateFetchers = true;
      }
    });
    cancelledFetcherLoads.clear();
    updateState({
      navigation: IDLE_NAVIGATION,
      revalidation: "idle",
      blockers,
      ...(didUpdateFetchers ? { fetchers } : {}),
    });

    // Only history restoration remains asynchronous. Keep the POP navigation's
    // promise and any new work waiting until the browser is back in place.
    function finishCancellation() {
      pendingDiscoveryCancellation = undefined;
      popstateNavigationDfd?.resolve();
      cancellation.resolve();
    }
    if (delta) {
      // Use the same compensating POP as navigation blockers. Additional native
      // Back/Forward presses during restoration have the same known limitation:
      // history does not identify which traversal caused the next POP event.
      unblockBlockerHistoryUpdate = finishCancellation;
      init.history.go(-delta);
    } else {
      finishCancellation();
    }
    return cancellation.promise;
  }

  // Call the action matched by the leaf route for this navigation and handle
  // redirects/errors
  async function handleAction(
    request: Request,
    dataStrategyInitiator: DataStrategyInitiator,
    location: Location,
    submission: Submission,
    matches: DataRouteMatch[],
    historyAction: NavigationType,
    scopedContext: RouterContextProvider,
    isFogOfWar: boolean,
    initialHydration: boolean,
    opts: { replace?: boolean; flushSync?: boolean } = {},
  ): Promise<HandleActionResult> {
    if (!future.unstable_customRouteDiscovery) interruptActiveLoads();

    // Put us in a submitting state
    let navigation = getSubmittingNavigation(
      location,
      matches,
      historyAction,
      submission,
    );
    updateState({ navigation }, { flushSync: opts.flushSync === true });

    if (isFogOfWar) {
      let discoverResult = await discoverRoutes(
        matches,
        location.pathname,
        request.signal,
      );
      if (
        (future.unstable_customRouteDiscovery && request.signal.aborted) ||
        discoverResult.type === "aborted"
      ) {
        return { shortCircuited: true };
      } else if (discoverResult.type === "cancelled") {
        await cancelDiscoveryNavigation();
        return { shortCircuited: true };
      } else if (discoverResult.type === "error") {
        if (discoverResult.partialMatches.length === 0) {
          let { matches, route } = getShortCircuitMatches(
            dataRoutes.activeRoutes,
          );
          return {
            matches,
            pendingActionResult: [
              route.id,
              {
                type: ResultType.error,
                error: discoverResult.error,
              },
            ],
          };
        }

        let boundaryId = findNearestBoundary(discoverResult.partialMatches)
          .route.id;
        return {
          matches: discoverResult.partialMatches,
          pendingActionResult: [
            boundaryId,
            {
              type: ResultType.error,
              error: discoverResult.error,
            },
          ],
        };
      } else if (!discoverResult.matches) {
        let { notFoundMatches, error, route } = handleNavigational404(
          location.pathname,
        );
        return {
          matches: notFoundMatches,
          pendingActionResult: [
            route.id,
            {
              type: ResultType.error,
              error,
            },
          ],
        };
      } else {
        matches = discoverResult.matches;
      }
    }

    if (future.unstable_customRouteDiscovery) interruptActiveLoads();
    // Call our action and get the result
    let result: DataResult;
    let actionMatch = getTargetMatch(matches, location);

    if (!actionMatch.route.action && !actionMatch.route.lazy) {
      result = {
        type: ResultType.error,
        error: getInternalRouterError(405, {
          method: request.method,
          pathname: location.pathname,
          routeId: actionMatch.route.id,
        }),
      };
    } else {
      let dsMatches = getTargetedDataStrategyMatches(
        mapRouteProperties,
        manifest,
        request,
        location,
        matches,
        actionMatch,
        initialHydration ? [] : hydrationRouteProperties,
        scopedContext,
      );
      let results = await callDataStrategy(
        request,
        location,
        dsMatches,
        scopedContext,
        null,
        dataStrategyInitiator,
        historyAction,
      );
      result = results[actionMatch.route.id];

      if (!result) {
        // If this error came from a parent middleware before the action ran,
        // then it won't be tied to the action route
        for (let match of matches) {
          if (results[match.route.id]) {
            result = results[match.route.id];
            break;
          }
        }
      }

      if (request.signal.aborted) {
        return { shortCircuited: true };
      }
    }

    if (isRedirectResult(result)) {
      let replace: boolean;
      if (opts && opts.replace != null) {
        replace = opts.replace;
      } else {
        // If the user didn't explicitly indicate replace behavior, replace if
        // we redirected to the exact same location we're currently at to avoid
        // double back-buttons
        let location = normalizeRedirectLocation(
          result.response.headers.get("Location")!,
          new URL(request.url),
          basename,
          init.history,
        );
        replace = location === state.location.pathname + state.location.search;
      }
      await startRedirectNavigation(
        request,
        result,
        true,
        dataStrategyInitiator,
        {
          submission,
          replace,
        },
      );
      return { shortCircuited: true };
    }

    if (isErrorResult(result)) {
      // Store off the pending error - we use it to determine which loaders
      // to call and will commit it when we complete the navigation
      let boundaryMatch = findNearestBoundary(matches, actionMatch.route.id);

      // By default, all submissions to the current location are REPLACE
      // navigations, but if the action threw an error that'll be rendered in
      // an errorElement, we fall back to PUSH so that the user can use the
      // back button to get back to the pre-submission form location to try
      // again
      if ((opts && opts.replace) !== true) {
        pendingAction = NavigationType.Push;
      }

      return {
        matches,
        pendingActionResult: [
          boundaryMatch.route.id,
          result,
          actionMatch.route.id,
        ],
      };
    }

    return {
      matches,
      pendingActionResult: [actionMatch.route.id, result],
    };
  }

  // Call all applicable loaders for the given matches, handling redirects,
  // errors, etc.
  async function handleLoaders(
    request: Request,
    dataStrategyInitiator: DataStrategyInitiator,
    location: Location,
    matches: DataRouteMatch[],
    historyAction: NavigationType,
    scopedContext: RouterContextProvider,
    isFogOfWar: boolean,
    overrideNavigation?: Navigation,
    submission?: Submission,
    fetcherSubmission?: Submission,
    replace?: boolean,
    initialHydration?: boolean,
    flushSync?: boolean,
    pendingActionResult?: PendingActionResult,
    callSiteDefaultShouldRevalidate?: boolean,
    hmrRouteIds?: Set<string>,
  ): Promise<HandleLoadersResult> {
    // Figure out the right navigation we want to use for data loading
    let loadingNavigation =
      overrideNavigation ||
      getLoadingNavigation(location, matches, historyAction, submission);

    // If this was a redirect from an action we don't have a "submission" but
    // we have it on the loading navigation so use that if available
    let activeSubmission =
      submission ||
      fetcherSubmission ||
      getSubmissionFromNavigation(loadingNavigation);

    // If this is an uninterrupted revalidation, we remain in our current idle
    // state.  If not, we need to switch to our loading state and load data,
    // preserving any new action data or existing action data (in the case of
    // a revalidation interrupting an actionReload)
    // Also (with "partial hydration"), don't update the state for the initial
    // data load since it's not a "navigation"
    let shouldUpdateNavigationState =
      !isUninterruptedRevalidation && !initialHydration;

    // When fog of war is enabled, we enter our `loading` state earlier so we
    // can discover new routes during the `loading` state.  We skip this if
    // we've already run actions since we would have done our matching already.
    // If the children() function threw then, we want to proceed with the
    // partial matches it discovered.
    if (isFogOfWar) {
      // Install before notifying subscribers, which may start a new navigation.
      pendingNavigationDiscoverySignal = request.signal;
      if (shouldUpdateNavigationState) {
        let actionData = getUpdatedActionData(pendingActionResult);
        updateState(
          {
            navigation: loadingNavigation,
            ...(actionData !== undefined ? { actionData } : {}),
          },
          {
            flushSync,
          },
        );
      }

      let discoverResult = await discoverRoutes(
        matches,
        location.pathname,
        request.signal,
      );
      if (pendingNavigationDiscoverySignal === request.signal) {
        pendingNavigationDiscoverySignal = null;
      }

      if (
        (future.unstable_customRouteDiscovery && request.signal.aborted) ||
        discoverResult.type === "aborted"
      ) {
        return { shortCircuited: true };
      } else if (discoverResult.type === "cancelled") {
        await cancelDiscoveryNavigation();
        return { shortCircuited: true };
      } else if (discoverResult.type === "error") {
        if (discoverResult.partialMatches.length === 0) {
          let { matches, route } = getShortCircuitMatches(
            dataRoutes.activeRoutes,
          );
          return {
            matches,
            loaderData: {},
            errors: {
              [route.id]: discoverResult.error,
            },
          };
        }

        let boundaryId = findNearestBoundary(discoverResult.partialMatches)
          .route.id;
        return {
          matches: discoverResult.partialMatches,
          loaderData: {},
          errors: {
            [boundaryId]: discoverResult.error,
          },
        };
      } else if (!discoverResult.matches) {
        let { error, notFoundMatches, route } = handleNavigational404(
          location.pathname,
        );
        return {
          matches: notFoundMatches,
          loaderData: {},
          errors: {
            [route.id]: error,
          },
        };
      } else {
        matches = discoverResult.matches;

        // We don't enter a navigation state during initial hydration, so the
        // discovered matches would otherwise not reach `state.matches` until
        // the loaders complete. Expose them now so the UI can render down to
        // the `HydrateFallback` of a newly discovered route while it loads.
        if (initialHydration && !request.signal.aborted) {
          updateState({ matches });
        }
      }
    }

    let { dsMatches, revalidatingFetchers } = getMatchesToLoad(
      request,
      scopedContext,
      mapRouteProperties,
      manifest,
      init.history,
      state,
      matches,
      activeSubmission,
      location,
      initialHydration ? [] : hydrationRouteProperties,
      initialHydration === true,
      isRevalidationRequired,
      cancelledFetcherLoads,
      fetchersQueuedForDeletion,
      fetchLoadMatches,
      fetchRedirectIds,
      dataRouteMatcher,
      pendingActionResult,
      callSiteDefaultShouldRevalidate,
      hmrRouteIds,
    );

    pendingNavigationLoadId = ++incrementingLoadId;

    // Short circuit if we have no loaders/middlewares to run, unless there's a
    // custom dataStrategy since they may have different revalidation rules
    // (i.e., single fetch)
    if (
      !init.dataStrategy &&
      !dsMatches.some((m) => m.shouldLoad) &&
      !dsMatches.some(
        (m) => m.route.middleware && m.route.middleware.length > 0,
      ) &&
      revalidatingFetchers.length === 0
    ) {
      let workingFetchers = new Map(state.fetchers);
      let didUpdateFetcherRedirects = markFetchRedirectsDone(workingFetchers);
      completeNavigation(
        location,
        {
          matches,
          loaderData: {},
          // Commit pending error if we're short circuiting
          errors:
            pendingActionResult && isErrorResult(pendingActionResult[1])
              ? { [pendingActionResult[0]]: pendingActionResult[1].error }
              : null,
          ...getActionDataForCommit(pendingActionResult),
          ...(didUpdateFetcherRedirects ? { fetchers: workingFetchers } : {}),
        },
        { flushSync },
      );
      return { shortCircuited: true };
    }

    let reusedLoaderData = initialHydration
      ? null
      : getReusedLoaderData(state.loaderData, matches);
    if (reusedLoaderData) {
      pendingReusedLoaderData.add(reusedLoaderData);
    }

    // Proxy navigation abort through to revalidation fetchers
    let abortPendingFetchRevalidations = () =>
      revalidatingFetchers.forEach((rf) => {
        // A newer request may have replaced this controller while we were loading.
        if (fetchControllers.get(rf.key) === rf.controller) {
          abortFetcher(rf.key);
        }
      });

    let loaderResults: Record<string, DataResult>;
    let fetcherResults: Record<string, DataResult>;
    try {
      if (shouldUpdateNavigationState) {
        let updates: Partial<RouterState> = {};
        if (!isFogOfWar) {
          // Only update navigation/actionNData if we didn't already do it above
          updates.navigation = loadingNavigation;
          let actionData = getUpdatedActionData(pendingActionResult);
          if (actionData !== undefined) {
            updates.actionData = actionData;
          }
        }
        if (revalidatingFetchers.length > 0) {
          updates.fetchers =
            getUpdatedRevalidatingFetchers(revalidatingFetchers);
        }
        updateState(updates, { flushSync });
      }

      revalidatingFetchers.forEach((rf) => {
        abortFetcher(rf.key);
        if (rf.controller) {
          // Fetchers use an independent AbortController so that aborting a fetcher
          // (via deleteFetcher) does not abort the triggering navigation that
          // triggered the revalidation
          fetchControllers.set(rf.key, rf.controller);
        }
      });

      if (pendingNavigationController) {
        pendingNavigationController.signal.addEventListener(
          "abort",
          abortPendingFetchRevalidations,
        );
      }

      ({ loaderResults, fetcherResults } = await callLoadersAndMaybeResolveData(
        dsMatches,
        revalidatingFetchers,
        request,
        location,
        scopedContext,
        dataStrategyInitiator,
        historyAction,
      ));
    } finally {
      if (reusedLoaderData) {
        pendingReusedLoaderData.delete(reusedLoaderData);
      }
    }

    if (request.signal.aborted) {
      return { shortCircuited: true };
    }

    // Clean up _after_ loaders have completed.  Don't clean up if we short
    // circuited because fetchControllers would have been aborted and
    // reassigned to new controllers for the next navigation
    if (pendingNavigationController) {
      pendingNavigationController.signal.removeEventListener(
        "abort",
        abortPendingFetchRevalidations,
      );
    }

    revalidatingFetchers.forEach((rf) => {
      // A newer request may have replaced this controller while we were loading.
      if (fetchControllers.get(rf.key) === rf.controller) {
        fetchControllers.delete(rf.key);
      }
    });

    // If any loaders returned a redirect Response, start a new REPLACE navigation
    let redirect = findRedirect(loaderResults);
    if (redirect) {
      await startRedirectNavigation(
        request,
        redirect.result,
        true,
        dataStrategyInitiator,
        {
          // Keep sending fetcher submissions through for shouldRevalidate
          fetcherSubmission,
          replace,
        },
      );
      return { shortCircuited: true };
    }

    redirect = findRedirect(fetcherResults);
    if (redirect) {
      // If this redirect came from a fetcher make sure we mark it in
      // fetchRedirectIds so it doesn't get revalidated on the next set of
      // loader executions
      fetchRedirectIds.add(redirect.key);
      await startRedirectNavigation(
        request,
        redirect.result,
        true,
        dataStrategyInitiator,
        {
          fetcherSubmission,
          replace,
        },
      );
      return { shortCircuited: true };
    }

    // Process and commit output from loaders
    let workingFetchers = new Map(state.fetchers);
    let { loaderData, errors } = processLoaderData(
      state,
      matches,
      loaderResults,
      pendingActionResult,
      revalidatingFetchers,
      fetcherResults,
      workingFetchers,
    );

    // Preserve SSR errors during partial hydration, but only report new client
    // errors to subscribers and RouterProvider's missed-error recovery.
    if (initialHydration && state.errors) {
      let newClientErrors = errors ?? null;
      errors = { ...state.errors, ...errors };
      clientErrors.set(errors, newClientErrors);
    }

    if (reusedLoaderData) {
      restoreReusedLoaderData(
        loaderData,
        reusedLoaderData,
        state.loaderData,
        matches,
        errors,
      );
    }

    let didUpdateFetcherRedirects = markFetchRedirectsDone(workingFetchers);
    let didAbortFetchLoads = abortStaleFetchLoads(
      pendingNavigationLoadId,
      workingFetchers,
    );
    let shouldUpdateFetchers =
      didUpdateFetcherRedirects ||
      didAbortFetchLoads ||
      revalidatingFetchers.length > 0;

    return {
      matches,
      loaderData,
      errors,
      ...(shouldUpdateFetchers ? { workingFetchers } : {}),
    };
  }

  function getUpdatedActionData(
    pendingActionResult: PendingActionResult | undefined,
  ): Record<string, RouteData> | null | undefined {
    if (pendingActionResult && !isErrorResult(pendingActionResult[1])) {
      // Keep the data of routes that are still rendered during the `loading`
      // state. The final commit replaces it with the new action's data only.
      // This is cast to `any` currently because `RouteData`uses any and it
      // would be a breaking change to use any.
      // TODO: (v9) change `RouteData` to use `unknown` instead of `any`
      return {
        ...state.actionData,
        [pendingActionResult[0]]: pendingActionResult[1].data as any,
      };
    } else if (state.actionData) {
      if (Object.keys(state.actionData).length === 0) {
        return null;
      } else {
        return state.actionData;
      }
    }
  }

  function getUpdatedRevalidatingFetchers(
    revalidatingFetchers: RevalidatingFetcher[],
  ) {
    let workingFetchers = new Map(state.fetchers);
    revalidatingFetchers.forEach((rf) => {
      let fetcher = workingFetchers.get(rf.key);
      let revalidatingFetcher = getLoadingFetcher(
        undefined,
        fetcher ? fetcher.data : undefined,
      );
      workingFetchers.set(rf.key, revalidatingFetcher);
    });
    return workingFetchers;
  }

  // Trigger a fetcher load/submit for the given fetcher key
  async function fetch(
    key: string,
    routeId: string,
    href: string | null,
    opts?: RouterFetchOptions,
  ) {
    if (pendingDiscoveryCancellation) await pendingDiscoveryCancellation;

    let flushSync = (opts && opts.flushSync) === true;

    // Consume this immediately before any async work kicks off so it doesn't stick
    // around for subsequent interrupting calls
    let instrumentationResultMetaReceiver =
      consumeInstrumentationClientResultMetaReceiver(router);

    let normalizedPath = normalizeTo(
      state.location,
      state.matches,
      basename,
      href,
      routeId,
      opts?.relative,
    );
    validateNavigationTarget(
      null,
      normalizedPath,
      init.history.createURL("/"),
      "reject",
    );

    // Abort the previous call after validation, so a rejected call leaves it
    // to settle the fetcher, and before awaiting getContext(), so it can't
    // redirect
    abortFetcher(key);

    let matches = dataRouteMatcher.match(normalizedPath);

    let fogOfWar = checkFogOfWar(matches, normalizedPath);
    if (fogOfWar.active && fogOfWar.matches) {
      matches = fogOfWar.matches;
    }

    if (instrumentationResultMetaReceiver) {
      let meta = getInstrumentationNavigateMeta(
        init.history,
        normalizedPath,
        matches,
      );
      instrumentationResultMetaReceiver(meta);
    }

    if (!matches) {
      setFetcherError(
        key,
        routeId,
        getInternalRouterError(404, { pathname: normalizedPath }),
        { flushSync },
      );
      return;
    }

    let { path, submission, error } = normalizeNavigateOptions(
      true,
      normalizedPath,
      opts,
    );

    if (error) {
      setFetcherError(key, routeId, error, { flushSync });
      return;
    }

    // Create a new context per fetch
    let scopedContext = init.getContext
      ? await init.getContext()
      : new RouterContextProvider();
    let preventScrollReset = (opts && opts.preventScrollReset) === true;

    // This call owns the fetcher now, so a redirect navigation started by the
    // previous call must no longer skip revalidating it or mark it done
    fetchRedirectIds.delete(key);

    if (submission && isMutationMethod(submission.formMethod)) {
      await handleFetcherAction(
        key,
        routeId,
        path,
        matches,
        scopedContext,
        fogOfWar.active,
        flushSync,
        preventScrollReset,
        submission,
        opts && opts.defaultShouldRevalidate,
      );
      return;
    }

    // Store off the match so we can call it's shouldRevalidate on subsequent
    // revalidations
    let loadMatch: FetchLoadMatch = {
      routeId,
      path,
      isDiscovering: fogOfWar.active,
    };
    fetchLoadMatches.set(key, loadMatch);
    await handleFetcherLoader(
      key,
      loadMatch,
      matches,
      scopedContext,
      flushSync,
      preventScrollReset,
      submission,
    );
  }

  function isNavigationAwaitingDiscovery() {
    // An aborted discovery callback may never settle. Only the active
    // navigation's discovery should prevent matching or completing it.
    return pendingNavigationDiscoverySignal?.aborted === false;
  }

  // Call the action for the matched fetcher.submit(), and then handle redirects,
  // errors, and revalidation
  async function handleFetcherAction(
    key: string,
    routeId: string,
    path: string,
    requestMatches: DataRouteMatch[],
    scopedContext: RouterContextProvider,
    isFogOfWar: boolean,
    flushSync: boolean,
    preventScrollReset: boolean,
    submission: Submission,
    callSiteDefaultShouldRevalidate: boolean | undefined,
  ) {
    if (!future.unstable_customRouteDiscovery) interruptActiveLoads();
    fetchLoadMatches.delete(key);

    // Put this fetcher into it's submitting state
    let existingFetcher = state.fetchers.get(key);
    updateFetcherState(key, getSubmittingFetcher(submission, existingFetcher), {
      flushSync,
    });

    let abortController = new AbortController();
    if (future.unstable_customRouteDiscovery) {
      fetchControllers.set(key, abortController);
    }
    let fetchRequest = createClientSideRequest(
      init.history,
      path,
      abortController.signal,
      submission,
    );

    if (isFogOfWar) {
      let discoverResult = await discoverRoutes(
        requestMatches,
        new URL(fetchRequest.url).pathname,
        fetchRequest.signal,
        key,
      );

      if (
        (future.unstable_customRouteDiscovery && fetchRequest.signal.aborted) ||
        discoverResult.type === "aborted"
      ) {
        return;
      } else if (discoverResult.type === "cancelled") {
        fetchControllers.delete(key);
        fetchLoadMatches.delete(key);
        updateFetcherState(key, getDoneFetcher(existingFetcher?.data), {
          flushSync,
        });
        return;
      } else if (discoverResult.type === "error") {
        setFetcherError(key, routeId, discoverResult.error, { flushSync });
        return;
      } else if (!discoverResult.matches) {
        setFetcherError(
          key,
          routeId,
          getInternalRouterError(404, { pathname: path }),
          { flushSync },
        );
        return;
      } else {
        requestMatches = discoverResult.matches;
      }
    }

    let match = getTargetMatch(requestMatches, path);

    if (!match.route.action && !match.route.lazy) {
      let error = getInternalRouterError(405, {
        method: submission.formMethod,
        pathname: path,
        routeId: routeId,
      });
      setFetcherError(key, routeId, error, { flushSync });
      return;
    }

    if (future.unstable_customRouteDiscovery) interruptActiveLoads();
    // Call the action for the fetcher
    fetchControllers.set(key, abortController);

    let originatingLoadId = incrementingLoadId;
    let fetchMatches = getTargetedDataStrategyMatches(
      mapRouteProperties,
      manifest,
      fetchRequest,
      path,
      requestMatches,
      match,
      hydrationRouteProperties,
      scopedContext,
    );
    let actionResults = await callDataStrategy(
      fetchRequest,
      path,
      fetchMatches,
      scopedContext,
      key,
      "fetcher",
    );
    let actionResult = actionResults[match.route.id];

    if (!actionResult) {
      // If this error came from a parent middleware before the action ran,
      // then it won't be tied to the action route
      for (let match of fetchMatches) {
        if (actionResults[match.route.id]) {
          actionResult = actionResults[match.route.id];
          break;
        }
      }
    }

    if (fetchRequest.signal.aborted) {
      // We can delete this so long as we weren't aborted by our own fetcher
      // re-submit which would have put _new_ controller is in fetchControllers
      if (fetchControllers.get(key) === abortController) {
        fetchControllers.delete(key);
      }
      return;
    }

    // We don't want errors bubbling up to the UI or redirects processed for
    // unmounted fetchers so we just revert them to idle
    if (fetchersQueuedForDeletion.has(key)) {
      if (isErrorResult(actionResult)) {
        updateFetcherState(key, getDoneFetcher(undefined));
        return;
      }
      if (isRedirectResult(actionResult)) {
        // We don't follow the redirect, but the action still ran. A navigation
        // may have cleared the revalidation flag while the action was pending.
        isRevalidationRequired = true;
        actionResult = { type: ResultType.data, data: undefined };
      }
      // Let SuccessResult's fall through for revalidation
    } else {
      if (isRedirectResult(actionResult)) {
        if (pendingNavigationLoadId > originatingLoadId) {
          // A new navigation was kicked off after our action started, so that
          // should take precedence over this redirect navigation.  That
          // navigation's loaders may have already run before our action
          // completed, so instead of following the redirect we fall through and
          // revalidate. A completed navigation may have cleared this flag.
          isRevalidationRequired = true;
          actionResult = { type: ResultType.data, data: undefined };
        } else {
          fetchControllers.delete(key);
          fetchRedirectIds.add(key);
          updateFetcherState(key, getLoadingFetcher(submission));
          return startRedirectNavigation(
            fetchRequest,
            actionResult,
            false,
            "fetcher",
            {
              fetcherSubmission: submission,
              preventScrollReset,
            },
          );
        }
      }

      // Process any non-redirect errors thrown
      if (isErrorResult(actionResult)) {
        setFetcherError(key, routeId, actionResult.error);
        return;
      }
    }

    // An older load may have cleared the action's initial invalidation while
    // it was submitting. Restore it now that the mutation has completed.
    isRevalidationRequired = true;

    // While a navigation awaits discovery, revalidate the displayed page.
    // Keep its URL and matches together so data strategies request the same
    // routes on the server. The navigation loads its own routes after discovery.
    let revalidationLocation = !isNavigationAwaitingDiscovery()
      ? state.navigation.location
      : undefined;
    let nextLocation = revalidationLocation || state.location;
    let revalidationRequest = createClientSideRequest(
      init.history,
      nextLocation,
      abortController.signal,
    );
    let matches = revalidationLocation
      ? dataRouteMatcher.match(revalidationLocation)
      : state.matches;

    invariant(matches, "Didn't find any matches after fetcher action");

    let loadId = ++incrementingLoadId;
    fetchReloadIds.set(key, loadId);

    let { dsMatches, revalidatingFetchers } = getMatchesToLoad(
      revalidationRequest,
      scopedContext,
      mapRouteProperties,
      manifest,
      init.history,
      state,
      matches,
      submission,
      nextLocation,
      hydrationRouteProperties,
      false,
      isRevalidationRequired,
      cancelledFetcherLoads,
      fetchersQueuedForDeletion,
      fetchLoadMatches,
      fetchRedirectIds,
      dataRouteMatcher,
      [match.route.id, actionResult],
      callSiteDefaultShouldRevalidate,
    );

    let canTakeOverNavigation =
      state.navigation.state === "loading" &&
      loadId > pendingNavigationLoadId &&
      !isNavigationAwaitingDiscovery();
    let reusedLoaderData = canTakeOverNavigation
      ? getReusedLoaderData(state.loaderData, matches)
      : null;
    if (reusedLoaderData) {
      pendingReusedLoaderData.add(reusedLoaderData);
    }

    let abortPendingFetchRevalidations = () =>
      revalidatingFetchers.forEach((rf) => {
        // A newer request may have replaced this controller while we were loading.
        if (fetchControllers.get(rf.key) === rf.controller) {
          abortFetcher(rf.key);
        }
      });

    let loaderResults: Record<string, DataResult>;
    let fetcherResults: Record<string, DataResult>;
    try {
      // Build an updated fetchers map for the updateState call below without
      // mutating state.fetchers.  Set the submitting fetcher into loading state
      // and put all revalidating fetchers (except the current one) into loading
      // state as well.
      let loadFetcher = getLoadingFetcher(submission, actionResult.data);
      let workingFetchers = new Map(state.fetchers);
      workingFetchers.set(key, loadFetcher);

      // Put all revalidating fetchers into the loading state, except for the
      // current fetcher which we want to keep in it's current loading state which
      // contains it's action submission info + action data
      revalidatingFetchers
        .filter((rf) => rf.key !== key)
        .forEach((rf) => {
          let staleKey = rf.key;
          let existingFetcher = workingFetchers.get(staleKey);
          let revalidatingFetcher = getLoadingFetcher(
            undefined,
            existingFetcher ? existingFetcher.data : undefined,
          );
          workingFetchers.set(staleKey, revalidatingFetcher);
          abortFetcher(staleKey);
          if (rf.controller) {
            fetchControllers.set(staleKey, rf.controller);
          }
        });

      updateState({ fetchers: workingFetchers });

      abortController.signal.addEventListener(
        "abort",
        abortPendingFetchRevalidations,
      );

      ({ loaderResults, fetcherResults } = await callLoadersAndMaybeResolveData(
        dsMatches,
        revalidatingFetchers,
        revalidationRequest,
        nextLocation,
        scopedContext,
        "fetcher",
      ));
    } finally {
      if (reusedLoaderData) {
        pendingReusedLoaderData.delete(reusedLoaderData);
      }
    }

    if (abortController.signal.aborted) {
      // Drop this before the aborted bail-out below.  An aborted fetcher goes
      // idle and is pruned from state.fetchers, and abortStaleFetchLoads
      // invariants on a fetcher existing for every key still in fetchReloadIds
      if (fetchReloadIds.get(key) === loadId) {
        fetchReloadIds.delete(key);
      }
      return;
    }

    abortController.signal.removeEventListener(
      "abort",
      abortPendingFetchRevalidations,
    );

    fetchReloadIds.delete(key);
    fetchControllers.delete(key);
    revalidatingFetchers.forEach((r) => {
      // A newer request may have replaced this controller while we were loading.
      if (fetchControllers.get(r.key) === r.controller) {
        fetchControllers.delete(r.key);
      }
    });

    let fetcherIsMounted = state.fetchers.has(key);

    // Generate a new local copy of `state` for the redirect navigation to read
    // from and eventually commit.  This avoids mutating the existing state.fetchers
    // map Map which React already holds a reference to from updateState() above
    let getRedirectStateWithDoneFetcher = (s: RouterState) => {
      // Since we let revalidations complete even if the submitting fetcher was
      // deleted, only put it back to idle if it hasn't been deleted.
      if (!fetcherIsMounted) return s;
      let workingFetchers = new Map(s.fetchers);
      workingFetchers.set(key, getDoneFetcher(actionResult.data));
      return { ...s, fetchers: workingFetchers };
    };

    let redirect = findRedirect(loaderResults);
    if (redirect) {
      // Advance state.fetchers to include the done fetcher before handing off
      // to the redirect navigation so that completeNavigation() sees it as idle.
      state = getRedirectStateWithDoneFetcher(state);
      return startRedirectNavigation(
        revalidationRequest,
        redirect.result,
        false,
        "fetcher",
        { preventScrollReset },
      );
    }

    redirect = findRedirect(fetcherResults);
    if (redirect) {
      // If this redirect came from a fetcher make sure we mark it in
      // fetchRedirectIds so it doesn't get revalidated on the next set of
      // loader executions
      fetchRedirectIds.add(redirect.key);
      state = getRedirectStateWithDoneFetcher(state);
      return startRedirectNavigation(
        revalidationRequest,
        redirect.result,
        false,
        "fetcher",
        { preventScrollReset },
      );
    }

    // Build finalFetchers before processing so that processLoaderData and
    // abortStaleFetchLoads can write revalidating-fetcher results into it
    // alongside the done-fetcher for this action.  Using a fresh Map ensures
    // we never mutate the Map that was handed to React via the earlier
    // updateState() call (see #14506).
    let finalFetchers = new Map(state.fetchers);
    if (fetcherIsMounted) {
      finalFetchers.set(key, getDoneFetcher(actionResult.data));
    }

    // Process and commit output from loaders
    let { loaderData, errors } = processLoaderData(
      state,
      matches,
      loaderResults,
      undefined,
      revalidatingFetchers,
      fetcherResults,
      finalFetchers,
    );

    abortStaleFetchLoads(loadId, finalFetchers);

    // If we are currently in a navigation loading state and this fetcher is
    // more recent than the navigation, we want the newer data so abort the
    // navigation and complete it with the fetcher data. A navigation that is
    // still awaiting discovery has no matches to complete with, and it bumps
    // its load id only afterwards, so leave it to finish on its own.
    if (
      state.navigation.state === "loading" &&
      loadId > pendingNavigationLoadId &&
      !isNavigationAwaitingDiscovery()
    ) {
      invariant(pendingAction, "Expected pending action");
      pendingNavigationController && pendingNavigationController.abort();

      // If the navigation came from a fetcher redirect, that fetcher is done
      // now that we're completing the navigation on its behalf
      markFetchRedirectsDone(finalFetchers);

      if (reusedLoaderData) {
        restoreReusedLoaderData(
          loaderData,
          reusedLoaderData,
          state.loaderData,
          matches,
          errors,
        );
      }

      completeNavigation(state.navigation.location, {
        matches,
        loaderData,
        errors,
        fetchers: finalFetchers,
      });
    } else {
      // Keep active snapshots in sync with fresher loaderData produced by a
      // concurrent background fetcher so a later fetcher error doesn't fall
      // back to an older value.
      for (let [id, value] of Object.entries(loaderData)) {
        if (value === ResetLoaderDataSymbol) {
          continue;
        }
        for (let reused of pendingReusedLoaderData) {
          if (Object.prototype.hasOwnProperty.call(reused, id)) {
            reused[id] = value;
          }
        }
      }

      // otherwise just update with the fetcher data, preserving any existing
      // loaderData for loaders that did not need to reload.  We have to
      // manually merge here since we aren't going through completeNavigation
      updateState({
        errors,
        loaderData: mergeLoaderData(
          state.loaderData,
          loaderData,
          state.matches,
          errors,
        ),
        fetchers: finalFetchers,
      });
      // A newer fetcher reload may still need to commit its mutation data.
      isRevalidationRequired = fetchReloadIds.size > 0;
    }
  }

  // Call the matched loader for fetcher.load(), handling redirects, errors, etc.
  async function handleFetcherLoader(
    key: string,
    loadMatch: FetchLoadMatch,
    matches: DataRouteMatch[],
    scopedContext: RouterContextProvider,
    flushSync: boolean,
    preventScrollReset: boolean,
    submission?: Submission,
  ) {
    let { routeId, path } = loadMatch;
    let existingFetcher = state.fetchers.get(key);
    updateFetcherState(
      key,
      getLoadingFetcher(
        submission,
        existingFetcher ? existingFetcher.data : undefined,
      ),
      { flushSync },
    );

    let abortController = new AbortController();
    if (future.unstable_customRouteDiscovery) {
      fetchControllers.set(key, abortController);
    }
    let fetchRequest = createClientSideRequest(
      init.history,
      path,
      abortController.signal,
    );

    if (loadMatch.isDiscovering) {
      let discoverResult = await discoverRoutes(
        matches,
        new URL(fetchRequest.url).pathname,
        fetchRequest.signal,
        key,
      );

      if (
        (future.unstable_customRouteDiscovery && fetchRequest.signal.aborted) ||
        discoverResult.type === "aborted"
      ) {
        return;
      } else if (discoverResult.type === "cancelled") {
        fetchControllers.delete(key);
        fetchLoadMatches.delete(key);
        updateFetcherState(key, getDoneFetcher(existingFetcher?.data), {
          flushSync,
        });
        return;
      } else if (discoverResult.type === "error") {
        setFetcherError(key, routeId, discoverResult.error, { flushSync });
        return;
      } else if (!discoverResult.matches) {
        setFetcherError(
          key,
          routeId,
          getInternalRouterError(404, { pathname: path }),
          { flushSync },
        );
        return;
      } else {
        matches = discoverResult.matches;
        // Update this load's record, not a newer load that may share its key.
        loadMatch.isDiscovering = false;
      }
    }

    let match = getTargetMatch(matches, path);

    // Call the loader for this fetcher route match
    fetchControllers.set(key, abortController);

    let originatingLoadId = incrementingLoadId;
    let dsMatches = getTargetedDataStrategyMatches(
      mapRouteProperties,
      manifest,
      fetchRequest,
      path,
      matches,
      match,
      hydrationRouteProperties,
      scopedContext,
    );
    let results = await callDataStrategy(
      fetchRequest,
      path,
      dsMatches,
      scopedContext,
      key,
      "fetcher",
    );
    let result = results[match.route.id];

    if (!result) {
      // If this error came from a parent middleware before the loader ran,
      // then it won't be tied to the fetcher target route
      for (let match of matches) {
        if (results[match.route.id]) {
          result = results[match.route.id];
          break;
        }
      }
    }
    // We can delete this so long as we weren't aborted by our our own fetcher
    // re-load which would have put _new_ controller is in fetchControllers
    if (fetchControllers.get(key) === abortController) {
      fetchControllers.delete(key);
    }

    if (fetchRequest.signal.aborted) {
      return;
    }

    // We don't want errors bubbling up or redirects followed for unmounted
    // fetchers, so short circuit here if it was removed from the UI
    if (fetchersQueuedForDeletion.has(key)) {
      updateFetcherState(key, getDoneFetcher(undefined));
      return;
    }

    // If the loader threw a redirect Response, start a new REPLACE navigation
    if (isRedirectResult(result)) {
      if (pendingNavigationLoadId > originatingLoadId) {
        // A new navigation was kicked off after our loader started, so that
        // should take precedence over this redirect navigation
        updateFetcherState(key, getDoneFetcher(undefined));
        return;
      } else {
        fetchRedirectIds.add(key);
        await startRedirectNavigation(fetchRequest, result, false, "fetcher", {
          preventScrollReset,
        });
        return;
      }
    }

    // Process any non-redirect errors thrown
    if (isErrorResult(result)) {
      setFetcherError(key, routeId, result.error);
      return;
    }

    // Put the fetcher back into an idle state
    updateFetcherState(key, getDoneFetcher(result.data));
  }

  /**
   * Utility function to handle redirects returned from an action or loader.
   * Normally, a redirect "replaces" the navigation that triggered it.  So, for
   * example:
   *
   *  - user is on /a
   *  - user clicks a link to /b
   *  - loader for /b redirects to /c
   *
   * In a non-JS app the browser would track the in-flight navigation to /b and
   * then replace it with /c when it encountered the redirect response.  In
   * the end it would only ever update the URL bar with /c.
   *
   * In client-side routing using pushState/replaceState, we aim to emulate
   * this behavior and we also do not update history until the end of the
   * navigation (including processed redirects).  This means that we never
   * actually touch history until we've processed redirects, so we just use
   * the history action from the original navigation (PUSH or REPLACE).
   */
  async function startRedirectNavigation(
    request: Request,
    redirect: RedirectResult,
    isNavigation: boolean,
    dataStrategyInitiator: DataStrategyInitiator,
    {
      submission,
      fetcherSubmission,
      preventScrollReset,
      replace,
    }: {
      submission?: Submission;
      fetcherSubmission?: Submission;
      preventScrollReset?: boolean;
      replace?: boolean;
    } = {},
  ) {
    // If we are interrupting a popstate navigation from a fetcher call that
    // redirected, resolve the pending promise since we won't reach completeNavigation
    // for that popstate navigation
    if (!isNavigation) {
      pendingPopstateNavigationDfd?.resolve();
      pendingPopstateNavigationDfd = null;
    }

    if (redirect.response.headers.has("X-Remix-Revalidate")) {
      isRevalidationRequired = true;
    }

    let location = redirect.response.headers.get("Location");
    invariant(location, "Expected a Location header on the redirect Response");
    let originalLocation = location;
    let currentUrl = new URL(request.url);
    location = normalizeRedirectLocation(
      location,
      currentUrl,
      basename,
      init.history,
    );
    validateNavigationTarget(
      originalLocation,
      location,
      currentUrl,
      "allow-explicit",
    );
    let redirectLocation = createLocation(state.location, location, {
      _isRedirect: true,
    });

    if (isBrowser) {
      let isDocumentReload = false;

      if (redirect.response.headers.has("X-Remix-Reload-Document")) {
        // Hard reload if the response contained X-Remix-Reload-Document
        isDocumentReload = true;
      } else if (isAbsoluteUrl(location)) {
        // We skip `history.createURL` here for absolute URLs because we don't
        // want to inherit the current `window.location` base URL
        const url = createURLImpl(location, routerWindow, true);
        isDocumentReload =
          // Hard reload if it's an absolute URL to a new origin
          url.origin !== routerWindow.location.origin ||
          // Hard reload if it's an absolute URL that does not match our basename
          stripBasename(url.pathname, basename) == null;
      }

      if (isDocumentReload) {
        if (replace) {
          routerWindow.location.replace(location);
        } else {
          routerWindow.location.assign(location);
        }
        return;
      }
    }

    // There's no need to abort on redirects, since we don't detect the
    // redirect until the action/loaders have settled
    pendingNavigationController = null;

    let redirectNavigationType =
      replace === true || redirect.response.headers.has("X-Remix-Replace")
        ? NavigationType.Replace
        : NavigationType.Push;

    // Use the incoming submission if provided, fallback on the active one in
    // state.navigation
    let { formMethod, formAction, formEncType } = state.navigation;
    if (
      !submission &&
      !fetcherSubmission &&
      formMethod &&
      formAction &&
      formEncType
    ) {
      submission = getSubmissionFromNavigation(state.navigation);
    }

    // If a 307/308 redirected a submission request, we want to preserve the
    // HTTP method and re-submit the POST/PUT/PATCH/DELETE as a submission
    // navigation to the redirected location.  A 307/308 from a loader keeps
    // its GET, even when a prior submission is still carried along for
    // shouldRevalidate.
    let activeSubmission = submission || fetcherSubmission;
    if (
      redirectPreserveMethodStatusCodes.has(redirect.response.status) &&
      isMutationMethod(request.method) &&
      activeSubmission
    ) {
      await startNavigation(redirectNavigationType, redirectLocation, {
        submission: {
          ...activeSubmission,
          formAction: location,
        },
        // Preserve these flags across redirects
        preventScrollReset: preventScrollReset || pendingPreventScrollReset,
        enableViewTransition: isNavigation
          ? pendingViewTransitionEnabled
          : undefined,
        dataStrategyInitiator,
      });
    } else {
      // If we have a navigation submission, we will preserve it through the
      // redirect navigation.  `matches` for the redirect destination haven't
      // been computed yet — handleLoaders will overwrite this with the real
      // matches (and historyAction) before the state update lands.
      let overrideNavigation = getLoadingNavigation(
        redirectLocation,
        [],
        redirectNavigationType,
        submission,
      );
      await startNavigation(redirectNavigationType, redirectLocation, {
        overrideNavigation,
        // Send fetcher submissions through for shouldRevalidate
        fetcherSubmission,
        // Preserve these flags across redirects
        preventScrollReset: preventScrollReset || pendingPreventScrollReset,
        enableViewTransition: isNavigation
          ? pendingViewTransitionEnabled
          : undefined,
        dataStrategyInitiator,
      });
    }
  }

  // Utility wrapper for calling dataStrategy client-side without having to
  // pass around the manifest, mapRouteProperties, etc.
  async function callDataStrategy(
    request: Request,
    path: To,
    matches: DataStrategyMatch[],
    scopedContext: RouterContextProvider,
    fetcherKey: string | null,
    initiator: DataStrategyInitiator,
    navigationType: NavigationType | null = null,
  ): Promise<Record<string, DataResult>> {
    let results: Record<string, DataStrategyResult>;
    let dataResults: Record<string, DataResult> = {};
    try {
      results = await callDataStrategyImpl(
        dataStrategyImpl as DataStrategyFunction<unknown>,
        request,
        path,
        matches,
        fetcherKey,
        initiator,
        scopedContext,
        false,
        navigationType,
      );
    } catch (e) {
      // If the outer dataStrategy method throws, just return the error for all
      // matches - and it'll naturally bubble to the root
      matches
        .filter((m) => m.shouldLoad)
        .forEach((m) => {
          dataResults[m.route.id] = {
            type: ResultType.error,
            error: e,
          };
        });
      return dataResults;
    }

    if (request.signal.aborted) {
      return dataResults;
    }

    // Stub errors where needed if they skipped returning data for routes
    // above a route which returned an error.  This is a problem if we don't
    // already have data (or errors) for the ancestor route because we won't be
    // able to render through that route in order to get down to the actual error
    // returned on the descendant route
    if (!isMutationMethod(request.method)) {
      for (let match of matches) {
        if (results[match.route.id]?.type === ResultType.error) {
          break;
        }
        if (
          !results.hasOwnProperty(match.route.id) &&
          !state.loaderData.hasOwnProperty(match.route.id) &&
          (!state.errors || !state.errors.hasOwnProperty(match.route.id)) &&
          match.shouldCallHandler()
        ) {
          results[match.route.id] = {
            type: ResultType.error,
            result: new Error(
              `No result returned from dataStrategy for route ${match.route.id}`,
            ),
          };
        }
      }
    }

    for (let [routeId, result] of Object.entries(results)) {
      if (isRedirectDataStrategyResult(result)) {
        let response = result.result as Response;
        dataResults[routeId] = {
          type: ResultType.redirect,
          response: normalizeRelativeRoutingRedirectResponse(
            response,
            request,
            routeId,
            matches,
            basename,
          ),
        };
      } else {
        dataResults[routeId] =
          await convertDataStrategyResultToDataResult(result);
      }
    }

    return dataResults;
  }

  async function callLoadersAndMaybeResolveData(
    matches: DataStrategyMatch[],
    fetchersToLoad: RevalidatingFetcher[],
    request: Request,
    location: Location,
    scopedContext: RouterContextProvider,
    initiator: DataStrategyInitiator,
    navigationType: NavigationType | null = null,
  ) {
    // Kick off loaders and fetchers in parallel
    let loaderResultsPromise = callDataStrategy(
      request,
      location,
      matches,
      scopedContext,
      null,
      initiator,
      navigationType,
    );

    let fetcherResultsPromise = Promise.all(
      fetchersToLoad.map(async (f) => {
        if (f.matches && f.match && f.request && f.controller) {
          let results = await callDataStrategy(
            f.request,
            f.path,
            f.matches,
            scopedContext,
            f.key,
            initiator,
            navigationType,
          );
          let result = results[f.match.route.id];
          // Fetcher results are keyed by fetcher key from here on out, not routeId
          return { [f.key]: result };
        } else {
          return Promise.resolve({
            [f.key]: {
              type: ResultType.error,
              error: getInternalRouterError(404, {
                pathname: f.path,
              }),
            } as ErrorResult,
          });
        }
      }),
    );

    let loaderResults = await loaderResultsPromise;
    let fetcherResults = (await fetcherResultsPromise).reduce(
      (acc, r) => Object.assign(acc, r),
      {},
    );

    return {
      loaderResults,
      fetcherResults,
    };
  }

  function interruptActiveLoads() {
    // Every interruption triggers a revalidation
    isRevalidationRequired = true;

    // Abort in-flight fetcher loads
    fetchLoadMatches.forEach((loadMatch, key) => {
      // Revalidation cannot restart discovery against the partial route tree.
      // Leave it running; explicit reuse/deletion of the fetcher still aborts it.
      if (future.unstable_customRouteDiscovery && loadMatch.isDiscovering)
        return;
      if (fetchControllers.has(key)) {
        cancelledFetcherLoads.add(key);
      }
      abortFetcher(key);
    });
  }

  function updateFetcherState(
    key: string,
    fetcher: Fetcher,
    opts: { flushSync?: boolean } = {},
  ) {
    let workingFetchers = new Map(state.fetchers);
    workingFetchers.set(key, fetcher);
    updateState(
      { fetchers: workingFetchers },
      { flushSync: (opts && opts.flushSync) === true },
    );
  }

  function setFetcherError(
    key: string,
    routeId: string,
    error: any,
    opts: { flushSync?: boolean } = {},
  ) {
    let boundaryMatch = findNearestBoundary(state.matches, routeId);
    // Build the new Map first and delete from there, we don't want to mutate the map React
    // already has a reference to.  It will be removed from `state.fetchers` on a
    // subsequent updateState() call
    let workingFetchers = new Map(state.fetchers);
    deleteFetcher(workingFetchers, key);
    updateState(
      {
        errors: {
          [boundaryMatch.route.id]: error,
        },
        fetchers: workingFetchers,
      },
      { flushSync: (opts && opts.flushSync) === true },
    );
  }

  function getFetcher<TData = any>(key: string): Fetcher<TData> {
    activeFetchers.set(key, (activeFetchers.get(key) || 0) + 1);
    // If this fetcher was previously marked for deletion, unmark it since we
    // have a new instance
    if (fetchersQueuedForDeletion.has(key)) {
      fetchersQueuedForDeletion.delete(key);
    }
    return state.fetchers.get(key) || IDLE_FETCHER;
  }

  function resetFetcher(key: string, opts?: { reason?: unknown }) {
    abortFetcher(key, opts?.reason);
    fetchLoadMatches.delete(key);
    cancelledFetcherLoads.delete(key);
    updateFetcherState(key, getDoneFetcher(null));
  }

  function deleteFetcher(fetchers: Map<string, Fetcher>, key: string): void {
    let fetcher = state.fetchers.get(key);
    // Don't abort the controller if this is a deletion of a fetcher.submit()
    // in it's loading phase since - we don't want to abort the corresponding
    // revalidation and want them to complete and land
    if (
      fetchControllers.has(key) &&
      !(fetcher && fetcher.state === "loading" && fetchReloadIds.has(key))
    ) {
      abortFetcher(key);
    }
    fetchLoadMatches.delete(key);
    fetchReloadIds.delete(key);
    fetchRedirectIds.delete(key);
    fetchersQueuedForDeletion.delete(key);
    cancelledFetcherLoads.delete(key);
    fetchers.delete(key);
  }

  function queueFetcherForDeletion(key: string): void {
    let count = (activeFetchers.get(key) || 0) - 1;
    if (count <= 0) {
      activeFetchers.delete(key);
      fetchersQueuedForDeletion.add(key);
    } else {
      activeFetchers.set(key, count);
    }
    updateState({ fetchers: new Map(state.fetchers) });
  }

  function abortFetcher(key: string, reason?: unknown) {
    let controller = fetchControllers.get(key);
    if (controller) {
      controller.abort(reason);
      fetchControllers.delete(key);
    }
  }

  function markFetchersDone(keys: string[], fetchers: Map<string, Fetcher>) {
    for (let key of keys) {
      let fetcher = fetchers.get(key);
      invariant(fetcher, `Expected fetcher: ${key}`);
      let doneFetcher = getDoneFetcher(fetcher.data);
      fetchers.set(key, doneFetcher);
    }
  }

  function markFetchRedirectsDone(fetchers: Map<string, Fetcher>): boolean {
    let doneKeys = [];
    let didUpdateFetchers = false;
    for (let key of fetchRedirectIds) {
      let fetcher = fetchers.get(key);
      if (!fetcher) {
        // Idle fetchers are pruned from state.fetchers, so this one is done
        fetchRedirectIds.delete(key);
      } else if (fetcher.state === "loading") {
        fetchRedirectIds.delete(key);
        doneKeys.push(key);
        didUpdateFetchers = true;
      }
    }
    markFetchersDone(doneKeys, fetchers);
    return didUpdateFetchers;
  }

  function abortStaleFetchLoads(
    landedId: number,
    fetchers: Map<string, Fetcher>,
  ): boolean {
    let yeetedKeys = [];
    for (let [key, id] of fetchReloadIds) {
      if (id < landedId) {
        let fetcher = fetchers.get(key);
        invariant(fetcher, `Expected fetcher: ${key}`);
        if (fetcher.state === "loading") {
          abortFetcher(key);
          fetchReloadIds.delete(key);
          yeetedKeys.push(key);
        }
      }
    }
    markFetchersDone(yeetedKeys, fetchers);
    return yeetedKeys.length > 0;
  }

  function getBlocker(key: string, fn: BlockerFunction) {
    let blocker: Blocker = state.blockers.get(key) || IDLE_BLOCKER;

    if (blockerFunctions.get(key) !== fn) {
      blockerFunctions.set(key, fn);
    }

    return blocker;
  }

  function deleteBlocker(key: string) {
    state.blockers.delete(key);
    blockerFunctions.delete(key);
  }

  // Utility function to update blockers, ensuring valid state transitions
  function updateBlocker(key: string, newBlocker: Blocker) {
    let blocker = state.blockers.get(key) || IDLE_BLOCKER;

    // Poor mans state machine :)
    // https://mermaid.live/edit#pako:eNqVkc9OwzAMxl8l8nnjAYrEtDIOHEBIgwvKJTReGy3_lDpIqO27k6awMG0XcrLlnz87nwdonESogKXXBuE79rq75XZO3-yHds0RJVuv70YrPlUrCEe2HfrORS3rubqZfuhtpg5C9wk5tZ4VKcRUq88q9Z8RS0-48cE1iHJkL0ugbHuFLus9L6spZy8nX9MP2CNdomVaposqu3fGayT8T8-jJQwhepo_UtpgBQaDEUom04dZhAN1aJBDlUKJBxE1ceB2Smj0Mln-IBW5AFU2dwUiktt_2Qaq2dBfaKdEup85UV7Yd-dKjlnkabl2Pvr0DTkTreM
    invariant(
      (blocker.state === "unblocked" && newBlocker.state === "blocked") ||
        (blocker.state === "blocked" && newBlocker.state === "blocked") ||
        (blocker.state === "blocked" && newBlocker.state === "proceeding") ||
        (blocker.state === "blocked" && newBlocker.state === "unblocked") ||
        (blocker.state === "proceeding" && newBlocker.state === "unblocked"),
      `Invalid blocker state transition: ${blocker.state} -> ${newBlocker.state}`,
    );

    let blockers = new Map(state.blockers);
    blockers.set(key, newBlocker);
    updateState({ blockers });
  }

  function shouldBlockNavigation({
    currentLocation,
    nextLocation,
    historyAction,
  }: {
    currentLocation: Location;
    nextLocation: Location;
    historyAction: NavigationType;
  }): string | undefined {
    if (blockerFunctions.size === 0) {
      return;
    }

    // We only support a single active blocker at the moment since we don't have
    // any compelling use cases for multi-blocker yet
    if (blockerFunctions.size > 1) {
      warning(false, "A router only supports one blocker at a time");
    }

    let entries = Array.from(blockerFunctions.entries());
    let [blockerKey, blockerFunction] = entries[entries.length - 1];
    let blocker = state.blockers.get(blockerKey);

    if (blocker && blocker.state === "proceeding") {
      // If the blocker is currently proceeding, we don't need to re-check
      // it and can let this navigation continue
      return;
    }

    // At this point, we know we're unblocked/blocked so we need to check the
    // user-provided blocker function
    if (blockerFunction({ currentLocation, nextLocation, historyAction })) {
      return blockerKey;
    }
  }

  function handleNavigational404(pathname: string) {
    let error = getInternalRouterError(404, { pathname });
    let routesToUse = dataRoutes.activeRoutes;
    let { matches, route } = getShortCircuitMatches(routesToUse);

    return { notFoundMatches: matches, route, error };
  }

  // Opt in to capturing and reporting scroll positions during navigations,
  // used by the <ScrollRestoration> component
  function enableScrollRestoration(
    positions: Record<string, number>,
    getPosition: GetScrollPositionFunction,
    getKey?: GetScrollRestorationKeyFunction,
  ) {
    savedScrollPositions = positions;
    getScrollPosition = getPosition;
    getScrollRestorationKey = getKey || null;

    // Perform initial hydration scroll restoration, since we miss the boat on
    // the initial updateState() because we've not yet rendered <ScrollRestoration/>
    // and therefore have no savedScrollPositions available
    if (!initialScrollRestored && state.navigation === IDLE_NAVIGATION) {
      initialScrollRestored = true;
      let y = getSavedScrollPosition(state.location, state.matches);
      if (y != null) {
        updateState({ restoreScrollPosition: y });
      }
    }

    return () => {
      savedScrollPositions = null;
      getScrollPosition = null;
      getScrollRestorationKey = null;
    };
  }

  function getScrollKey(location: Location, matches: DataRouteMatch[]) {
    if (getScrollRestorationKey) {
      let key = getScrollRestorationKey(
        location,
        matches.map((m) => convertRouteMatchToUiMatch(m, state.loaderData)),
      );
      return key || location.key;
    }
    return location.key;
  }

  function saveScrollPosition(
    location: Location,
    matches: DataRouteMatch[],
  ): void {
    if (savedScrollPositions && getScrollPosition) {
      let key = getScrollKey(location, matches);
      savedScrollPositions[key] = getScrollPosition();
    }
  }

  function getSavedScrollPosition(
    location: Location,
    matches: DataRouteMatch[],
  ): number | null {
    if (savedScrollPositions) {
      let key = getScrollKey(location, matches);
      let y = savedScrollPositions[key];
      if (typeof y === "number") {
        return y;
      }
    }
    return null;
  }

  function checkFogOfWar(
    matches: DataRouteMatch[] | null,
    pathname: string,
  ): { active: boolean; matches: DataRouteMatch[] | null } {
    if (init.patchRoutesOnNavigation) {
      if (!matches) {
        let fogMatches = dataRouteMatcher.match(pathname, true);

        return { active: true, matches: fogMatches || [] };
      } else {
        if (Object.keys(matches[0].params).length > 0) {
          // If we matched a dynamic param or a splat, it might only be because
          // we haven't yet discovered other routes that would match with a
          // higher score.  Call patchRoutesOnNavigation just to be sure
          let partialMatches = dataRouteMatcher.match(pathname, true);
          return { active: true, matches: partialMatches };
        }
      }
    }

    return { active: false, matches: null };
  }

  type DiscoverRoutesSuccessResult = {
    type: "success";
    matches: DataRouteMatch[] | null;
  };
  type DiscoverRoutesErrorResult = {
    type: "error";
    error: any;
    partialMatches: DataRouteMatch[];
  };
  type DiscoverRoutesAbortedResult = { type: "aborted" };
  type DiscoverRoutesResult =
    | DiscoverRoutesSuccessResult
    | DiscoverRoutesErrorResult
    | DiscoverRoutesAbortedResult
    | { type: "cancelled" };

  async function discoverRoutes(
    matches: DataRouteMatch[],
    pathname: string,
    signal: AbortSignal,
    fetcherKey?: string,
  ): Promise<DiscoverRoutesResult> {
    if (!init.patchRoutesOnNavigation) {
      return { type: "success", matches };
    }

    let partialMatches: DataRouteMatch[] | null = matches;
    while (true) {
      let localManifest = manifest;
      try {
        await init.patchRoutesOnNavigation({
          signal,
          path: pathname,
          matches: partialMatches,
          fetcherKey,
          patch: (routeId, children) => {
            if (signal.aborted) return;
            patchRoutesImpl(
              routeId,
              children,
              dataRoutes,
              localManifest,
              mapRouteProperties,
              false,
            );
          },
        });
      } catch (e) {
        if (future.unstable_customRouteDiscovery) {
          if (signal.aborted) return { type: "aborted" };
          if (e instanceof DiscoveryCancelledError)
            return { type: "cancelled" };
        }
        return { type: "error", error: e, partialMatches };
      }

      if (signal.aborted) {
        return { type: "aborted" };
      }

      let newMatches = dataRouteMatcher.match(pathname);
      let newPartialMatches: DataRouteMatch[] | null = null;

      if (newMatches) {
        if (Object.keys(newMatches[0].params).length === 0) {
          // Static match - use it
          return { type: "success", matches: newMatches };
        } else {
          // Dynamic match - confirm this is the best match.
          newPartialMatches = dataRouteMatcher.match(pathname, true);

          // If we matched deeper into the same branch of `partialMatches` we were already
          // checking, we want to make another pass through `patchRoutesOnNavigation()`
          let matchedDeeper =
            newPartialMatches &&
            partialMatches.length < newPartialMatches.length &&
            compareMatches(
              partialMatches,
              newPartialMatches.slice(0, partialMatches.length),
            );

          if (!matchedDeeper) {
            // Otherwise, use the dynamic matches
            return { type: "success", matches: newMatches };
          }
        }
      }

      // Perform partial matching if we didn't already do it above
      if (!newPartialMatches) {
        newPartialMatches = dataRouteMatcher.match(pathname, true);
      }

      // Avoid loops if the second pass results in the same partial matches
      if (
        !newPartialMatches ||
        compareMatches(partialMatches, newPartialMatches)
      ) {
        return { type: "success", matches: null };
      }

      partialMatches = newPartialMatches;
    }
  }

  function compareMatches(a: DataRouteMatch[], b: DataRouteMatch[]) {
    return (
      a.length === b.length && a.every((m, i) => m.route.id === b[i].route.id)
    );
  }

  function _internalSetRoutes(newRoutes: DataRouteObject[]) {
    manifest = {};
    dataRoutes.setHmrRoutes(
      convertRoutesToDataRoutes(
        newRoutes,
        mapRouteProperties,
        undefined,
        manifest,
      ),
    );
  }

  function patchRoutes(
    routeId: string | null,
    children: RouteObject[],
    unstable_allowElementMutations = false,
  ): void {
    patchRoutesImpl(
      routeId,
      children,
      dataRoutes,
      manifest,
      mapRouteProperties,
      unstable_allowElementMutations,
    );

    // If we are not in the middle of an HMR revalidation and we changed the
    // routes, provide a new identity and trigger a reflow via `updateState`
    // to re-run memoized `router.routes` dependencies.
    // HMR will already update the identity and reflow when it lands
    // `inFlightDataRoutes` in `completeNavigation`
    if (!dataRoutes.hasHMRRoutes) {
      updateState({});
    }
  }

  router = {
    get basename() {
      return basename;
    },
    get future() {
      return future;
    },
    get state() {
      return state;
    },
    get routes() {
      return dataRoutes.stableRoutes;
    },
    match(locationArg) {
      return dataRouteMatcher.match(locationArg);
    },
    get manifest() {
      return manifest;
    },
    get window() {
      return routerWindow;
    },
    initialize,
    subscribe,
    enableScrollRestoration,
    navigate,
    fetch,
    revalidate,
    // Passthrough to history-aware createHref used by useHref so we get proper
    // hash-aware URLs in DOM paths
    createHref: (to: To) => init.history.createHref(to),
    createURL: (to: To) => init.history.createURL(to),
    encodeLocation: (to: To) => init.history.encodeLocation(to),
    getFetcher,
    resetFetcher,
    deleteFetcher: queueFetcherForDeletion,
    dispose,
    getBlocker,
    deleteBlocker,
    patchRoutes,
    _internalFetchControllers: fetchControllers,
    // TODO: Remove setRoutes, it's temporary to avoid dealing with
    // updating the tree while validating the update algorithm.
    _internalSetRoutes,
    _internalRevalidateForHMR,
    _internalSetStateDoNotUseOrYouWillBreakYourApp(newState) {
      if (newState.loaderData) {
        // Respect intentional loaderData updates and removals (such as RSC
        // `_elementSkipped` deleting a route's key) so an in-flight navigation
        // or fetcher takeover does not restore removed keys or stale values.
        for (let reused of pendingReusedLoaderData) {
          for (let id of Object.keys(reused)) {
            if (Object.prototype.hasOwnProperty.call(newState.loaderData, id)) {
              reused[id] = newState.loaderData[id];
            } else {
              delete reused[id];
            }
          }
        }
      }
      updateState(newState);
    },
  };

  if (init.instrumentations) {
    router = instrumentClientSideRouter(
      router,
      init.instrumentations
        .map((i) => i.router)
        .filter(Boolean) as InstrumentRouterFunction[],
    );
  }

  return router;
}
//#endregion

////////////////////////////////////////////////////////////////////////////////
//#region createStaticHandler
////////////////////////////////////////////////////////////////////////////////

export interface CreateStaticHandlerOptions {
  basename?: string;
  mapRouteProperties?: MapRoutePropertiesFunction;
  instrumentations?: Pick<ServerInstrumentation, "route">[];
  future?: Partial<FutureConfig>;
}

/**
 * Create a static handler to perform server-side data loading
 *
 * @example
 * export async function handleRequest(request: Request) {
 *   let { query, dataRoutes } = createStaticHandler(routes);
 *   let context = await query(request);
 *
 *   if (context instanceof Response) {
 *     return context;
 *   }
 *
 *   let router = createStaticRouter(dataRoutes, context);
 *   return new Response(
 *     ReactDOMServer.renderToString(<StaticRouterProvider ... />),
 *     { headers: { "Content-Type": "text/html" } }
 *   );
 * }
 *
 * @public
 * @category Data Routers
 * @mode data
 * @param routes The {@link RouteObject | route objects} to create a static
 * handler for
 * @param opts Options
 * @param opts.basename The base URL for the static handler (default: `/`)
 * @param opts.future Future flags for the static handler
 * @returns A static handler that can be used to query data for the provided
 * routes
 */
export function createStaticHandler(
  routes: RouteObject[],
  opts?: CreateStaticHandlerOptions,
): StaticHandler {
  invariant(
    routes.length > 0,
    "You must provide a non-empty routes array to createStaticHandler",
  );

  let manifest: RouteManifest = {};
  let basename = (opts ? opts.basename : null) || "/";
  let _mapRouteProperties = opts?.mapRouteProperties;
  let mapRouteProperties: MapRoutePropertiesFunction = _mapRouteProperties
    ? _mapRouteProperties
    : () => ({});
  // Currently unused in the static handler, but available for additional flags in the future
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  let future: FutureConfig = {
    ...opts?.future,
  };
  let dataRouteMatcher = createDataRouteMatcher(future, basename);

  // Leverage the existing mapRouteProperties logic to execute instrumentRoute
  // (if it exists) on all routes in the application
  if (opts?.instrumentations) {
    let instrumentations = opts.instrumentations;

    mapRouteProperties = (route: DataRouteObject) => {
      return {
        ..._mapRouteProperties?.(route),
        ...getRouteInstrumentationUpdates(
          instrumentations
            .map((i) => i.route)
            .filter(Boolean) as InstrumentRouteFunction[],
          route,
        ),
      };
    };
  }

  let dataRoutes = convertRoutesToDataRoutes(
    routes,
    mapRouteProperties,
    undefined,
    manifest,
  );
  dataRouteMatcher.update(dataRoutes);
  let match: StaticHandler["match"] = (locationArg) =>
    dataRouteMatcher.match(locationArg);

  /**
   * The query() method is intended for document requests, in which we want to
   * call an optional action and potentially multiple loaders for all nested
   * routes.  It returns a StaticHandlerContext object, which is very similar
   * to the router state (location, loaderData, actionData, errors, etc.) and
   * also adds SSR-specific information such as the statusCode and headers
   * from action/loaders Responses.
   *
   * It _should_ never throw and should report all errors through the
   * returned handlerContext.errors object, properly associating errors to
   * their error boundary.  Additionally, it tracks _deepestRenderedBoundaryId
   * which can be used to emulate React error boundaries during SSR by performing
   * a second pass only down to the boundaryId.
   *
   * The one exception where we do not return a StaticHandlerContext is when a
   * redirect response is returned or thrown from any action/loader.  We
   * propagate that out and return the raw Response so the HTTP server can
   * return it directly.
   *
   * - `opts.requestContext` is an optional server context that will be passed
   *   to actions/loaders in the `context` parameter
   * - `opts.skipLoaderErrorBubbling` is an optional parameter that will prevent
   *   the bubbling of errors which allows single-fetch-type implementations
   *   where the client will handle the bubbling and we may need to return data
   *   for the handling route
   */
  async function query(
    request: Parameters<StaticHandler["query"]>[0],
    {
      requestContext,
      filterMatchesToLoad,
      skipLoaderErrorBubbling,
      skipRevalidation,
      dataStrategy,
      generateMiddlewareResponse,
      normalizePath,
    }: Parameters<StaticHandler["query"]>[1] = {},
  ): Promise<StaticHandlerContext | Response> {
    let normalizePathImpl = normalizePath || defaultNormalizePath;
    let method = request.method;
    let location = createLocation(
      "",
      normalizePathImpl(request),
      null,
      "default",
    );
    let matches = dataRouteMatcher.match(location);
    requestContext =
      requestContext != null ? requestContext : new RouterContextProvider();

    // SSR supports HEAD requests while SPA doesn't
    if (!isValidMethod(method) && method !== "HEAD") {
      let error = getInternalRouterError(405, { method });
      let { matches: methodNotAllowedMatches, route } =
        getShortCircuitMatches(dataRoutes);
      let staticContext: StaticHandlerContext = {
        basename,
        location,
        matches: methodNotAllowedMatches,
        loaderData: {},
        actionData: null,
        errors: {
          [route.id]: error,
        },
        statusCode: error.status,
        loaderHeaders: {},
        actionHeaders: {},
        _match: match,
      };
      return generateMiddlewareResponse
        ? generateMiddlewareResponse(() => Promise.resolve(staticContext), {
            isErrorRender: true,
          })
        : staticContext;
    } else if (!matches) {
      let error = getInternalRouterError(404, { pathname: location.pathname });
      let { matches: notFoundMatches, route } =
        getShortCircuitMatches(dataRoutes);
      let staticContext: StaticHandlerContext = {
        basename,
        location,
        matches: notFoundMatches,
        loaderData: {},
        actionData: null,
        errors: {
          [route.id]: error,
        },
        statusCode: error.status,
        loaderHeaders: {},
        actionHeaders: {},
        _match: match,
      };
      return generateMiddlewareResponse
        ? generateMiddlewareResponse(() => Promise.resolve(staticContext), {
            isErrorRender: true,
          })
        : staticContext;
    }

    // The `stream` API is what enables middleware execution and makes 3 changes
    // from the original `respond` API:
    //  - It _always_ runs the middleware pipeline down to the `stream()`
    //    function even if middleware doesn't exist
    //  - We can now insert arbitrary logic at the end of the middleware
    //    chain (inside the leaf `next()` call) such as running a server
    //    action and let route middlewares apply to that action.
    //  - We have control over the calling/awaiting of query() which
    //    theoretically would allow us to send down the `actionResult`
    //    immediately and then stream the entirety of the `query`/`staticContext`
    //    info.  That has other implications though which we may not want,
    //    such as not being able to leverage `headers()`, or respect
    //    redirects from loaders after a server action, etc.
    //    - If we decide this isn't warranted than the stream implementation
    //      can simplify and potentially even collapse back into respond()
    if (generateMiddlewareResponse) {
      invariant(
        requestContext instanceof RouterContextProvider,
        "When using middleware in `staticHandler.query()`, any provided " +
          "`requestContext` must be an instance of `RouterContextProvider`",
      );
      try {
        await loadLazyMiddlewareForMatches(
          matches,
          manifest,
          mapRouteProperties,
        );
        let renderedStaticContext: StaticHandlerContext | undefined;
        let response = await runServerMiddlewarePipeline(
          {
            request,
            url: createDataFunctionUrl(request, location),
            pattern: getRoutePattern(matches),
            matches,
            params: matches[0].params,
            context: requestContext,
          },
          async () => {
            let res = await generateMiddlewareResponse(
              async (
                revalidationRequest: Request,
                opts: {
                  filterMatchesToLoad?:
                    | ((match: DataRouteMatch) => boolean)
                    | undefined;
                } = {},
              ) => {
                let result = await queryImpl(
                  revalidationRequest,
                  location,
                  matches!,
                  requestContext,
                  dataStrategy || null,
                  skipLoaderErrorBubbling === true,
                  null,
                  "filterMatchesToLoad" in opts
                    ? (opts.filterMatchesToLoad ?? null)
                    : (filterMatchesToLoad ?? null),
                  skipRevalidation === true,
                );

                if (isResponse(result)) {
                  return result;
                }
                // When returning StaticHandlerContext, we patch back in the location here
                // since we need it for React Context.  But this helps keep our submit and
                // loadRouteData operating on a Request instead of a Location
                renderedStaticContext = {
                  location,
                  basename,
                  ...result,
                  _match: match,
                };
                return renderedStaticContext;
              },
            );
            return res;
          },
          async (error, routeId) => {
            // Redirects propagate verbatim
            if (isRedirectResponse(error)) {
              return error;
            }

            // All other thrown responses during document/data request bubble
            // to the boundary
            if (isResponse(error)) {
              try {
                error = new ErrorResponseImpl(
                  error.status,
                  error.statusText,
                  await parseResponseBody(error),
                );
              } catch (e) {
                error = e;
              }
            }

            if (isDataWithResponseInit(error)) {
              // Convert thrown data() values to ErrorResponses for the UI
              error = dataWithResponseInitToErrorResponse(error);
            }

            if (renderedStaticContext) {
              // We rendered an HTML response and caught an error going back up
              // the middleware chain - render again with an updated context

              // If we had loaderData for the route that threw, clear it out
              // to align server/client behavior.  Client side middleware uses
              // dataStrategy and a given route can only have one result, so the
              // error overwrites any prior loader data.  Remove the key, as for
              // a loader error, so the route reloads on the next navigation.
              delete renderedStaticContext.loaderData[routeId];

              let staticContext = getStaticContextFromError(
                dataRoutes,
                renderedStaticContext,
                error,
                skipLoaderErrorBubbling
                  ? routeId
                  : findNearestBoundary(matches, routeId).route.id,
              );
              return generateMiddlewareResponse(
                () => Promise.resolve(staticContext),
                { isErrorRender: true },
              );
            } else {
              // We never even got to the handlers, so we've got no data -
              // just create an empty context reflecting the error.

              // Find the boundary at or above the source of the middleware
              // error or the highest loader. We can't render any UI below
              // the highest loader since we have no loader data available
              let boundaryRouteId = skipLoaderErrorBubbling
                ? routeId
                : findNearestBoundary(
                    matches,
                    matches.find(
                      (m) => m.route.id === routeId || m.route.loader,
                    )?.route.id || routeId,
                  ).route.id;

              let staticContext: StaticHandlerContext = {
                matches: matches!,
                location,
                basename,
                loaderData: {},
                actionData: null,
                errors: {
                  [boundaryRouteId]: error,
                },
                statusCode: isRouteErrorResponse(error) ? error.status : 500,
                actionHeaders: {},
                loaderHeaders: {},
                _match: match,
              };
              return generateMiddlewareResponse(
                () => Promise.resolve(staticContext),
                { isErrorRender: true },
              );
            }
          },
        );

        invariant(isResponse(response), "Expected a response in query()");
        return response;
      } catch (e) {
        if (isResponse(e)) {
          return e;
        }
        throw e;
      }
    }

    let result = await queryImpl(
      request,
      location,
      matches,
      requestContext,
      dataStrategy || null,
      skipLoaderErrorBubbling === true,
      null,
      filterMatchesToLoad || null,
      skipRevalidation === true,
    );

    if (isResponse(result)) {
      return result;
    }

    // When returning StaticHandlerContext, we patch back in the location here
    // since we need it for React Context.  But this helps keep our submit and
    // loadRouteData operating on a Request instead of a Location
    return { location, basename, ...result, _match: match };
  }

  /**
   * The queryRoute() method is intended for targeted route requests, either
   * for fetch ?_data requests or resource route requests.  In this case, we
   * are only ever calling a single action or loader, and we are returning the
   * returned value directly.  In most cases, this will be a Response returned
   * from the action/loader, but it may be a primitive or other value as well -
   * and in such cases the calling context should handle that accordingly.
   *
   * We do respect the throw/return differentiation, so if an action/loader
   * throws, then this method will throw the value.  This is important so we
   * can do proper boundary identification in Remix where a thrown Response
   * must go to the Catch Boundary but a returned Response is happy-path.
   *
   * One thing to note is that any Router-initiated Errors that make sense
   * to associate with a status code will be thrown as an ErrorResponse
   * instance which include the raw Error, such that the calling context can
   * serialize the error as they see fit while including the proper response
   * code.  Examples here are 404 and 405 errors that occur prior to reaching
   * any user-defined loaders.
   *
   * - `opts.routeId` allows you to specify the specific route handler to call.
   *   If not provided the handler will determine the proper route by matching
   *   against `request.url`
   * - `opts.requestContext` is an optional server context that will be passed
   *    to actions/loaders in the `context` parameter
   */
  async function queryRoute(
    request: Parameters<StaticHandler["queryRoute"]>[0],
    {
      routeId,
      requestContext,
      dataStrategy,
      generateMiddlewareResponse,
      normalizePath,
    }: Parameters<StaticHandler["queryRoute"]>[1] = {},
  ): Promise<any> {
    let normalizePathImpl = normalizePath || defaultNormalizePath;
    let method = request.method;
    let location = createLocation(
      "",
      normalizePathImpl(request),
      null,
      "default",
    );
    let matches = dataRouteMatcher.match(location);
    requestContext =
      requestContext != null ? requestContext : new RouterContextProvider();

    // SSR supports HEAD requests while SPA doesn't
    if (!isValidMethod(method) && method !== "HEAD" && method !== "OPTIONS") {
      throw getInternalRouterError(405, { method });
    } else if (!matches) {
      throw getInternalRouterError(404, { pathname: location.pathname });
    }

    let match = routeId
      ? matches.find((m) => m.route.id === routeId)
      : getTargetMatch(matches, location);

    if (routeId && !match) {
      throw getInternalRouterError(403, {
        pathname: location.pathname,
        routeId,
      });
    } else if (!match) {
      // This should never hit I don't think?
      throw getInternalRouterError(404, { pathname: location.pathname });
    }

    if (generateMiddlewareResponse) {
      invariant(
        requestContext instanceof RouterContextProvider,
        "When using middleware in `staticHandler.queryRoute()`, any provided " +
          "`requestContext` must be an instance of `RouterContextProvider`",
      );
      await loadLazyMiddlewareForMatches(matches, manifest, mapRouteProperties);
      let response = await runServerMiddlewarePipeline(
        {
          request,
          url: createDataFunctionUrl(request, location),
          pattern: getRoutePattern(matches),
          matches,
          params: matches[0].params,
          context: requestContext,
        },
        async () => {
          let res = await generateMiddlewareResponse(
            async (innerRequest: Request) => {
              let result = await queryImpl(
                innerRequest,
                location,
                matches!,
                requestContext,
                dataStrategy || null,
                false,
                match!,
                null,
                false,
              );

              let processed = handleQueryResult(result);

              return isResponse(processed)
                ? processed
                : typeof processed === "string"
                  ? new Response(processed)
                  : Response.json(processed);
            },
          );
          return res;
        },
        (error) => {
          if (isDataWithResponseInit(error)) {
            // Convert thrown data() values to Responses for resource routes
            return Promise.resolve(dataWithResponseInitToResponse(error));
          }
          if (isResponse(error)) {
            return Promise.resolve(error);
          }
          throw error;
        },
      );
      return response;
    }

    let result = await queryImpl(
      request,
      location,
      matches,
      requestContext,
      dataStrategy || null,
      false,
      match,
      null,
      false,
    );

    return handleQueryResult(result);

    function handleQueryResult(result: Awaited<ReturnType<typeof queryImpl>>) {
      if (isResponse(result)) {
        return result;
      }

      let error = result.errors ? Object.values(result.errors)[0] : undefined;
      if (error !== undefined) {
        // If we got back result.errors, that means the loader/action threw
        // _something_ that wasn't a Response, but it's not guaranteed/required
        // to be an `instanceof Error` either, so we have to use throw here to
        // preserve the "error" state outside of queryImpl.
        throw error;
      }

      // Pick off the right state value to return
      if (result.actionData) {
        return Object.values(result.actionData)[0];
      }

      if (result.loaderData) {
        return Object.values(result.loaderData)[0];
      }

      return undefined;
    }
  }

  async function queryImpl(
    request: Request,
    location: Location,
    matches: DataRouteMatch[],
    requestContext: unknown,
    dataStrategy: DataStrategyFunction<unknown> | null,
    skipLoaderErrorBubbling: boolean,
    routeMatch: DataRouteMatch | null,
    filterMatchesToLoad: ((m: DataRouteMatch) => boolean) | null,
    skipRevalidation: boolean,
  ): Promise<
    Omit<StaticHandlerContext, "location" | "basename" | "_match"> | Response
  > {
    invariant(
      request.signal,
      "query()/queryRoute() requests must contain an AbortController signal",
    );

    try {
      if (isMutationMethod(request.method)) {
        let result = await submit(
          request,
          location,
          matches,
          routeMatch || getTargetMatch(matches, location),
          requestContext,
          dataStrategy,
          skipLoaderErrorBubbling,
          routeMatch != null,
          filterMatchesToLoad,
          skipRevalidation,
        );
        return result;
      }

      let result = await loadRouteData(
        request,
        location,
        matches,
        requestContext,
        dataStrategy,
        skipLoaderErrorBubbling,
        routeMatch,
        filterMatchesToLoad,
      );
      return isResponse(result)
        ? result
        : {
            ...result,
            actionData: null,
            actionHeaders: {},
          };
    } catch (e) {
      // If the user threw/returned a Response in callLoaderOrAction for a
      // `queryRoute` call, we throw the `DataStrategyResult` to bail out early
      // and then return or throw the raw Response here accordingly
      if (isDataStrategyResult(e) && isResponse(e.result)) {
        if (e.type === ResultType.error) {
          throw e.result;
        }
        return e.result;
      }
      // Redirects are always returned since they don't propagate to catch
      // boundaries
      if (isRedirectResponse(e)) {
        return e;
      }
      throw e;
    }
  }

  async function submit(
    request: Request,
    location: Location,
    matches: DataRouteMatch[],
    actionMatch: DataRouteMatch,
    requestContext: unknown,
    dataStrategy: DataStrategyFunction<unknown> | null,
    skipLoaderErrorBubbling: boolean,
    isRouteRequest: boolean,
    filterMatchesToLoad: ((m: DataRouteMatch) => boolean) | null,
    skipRevalidation: boolean,
  ): Promise<
    Omit<StaticHandlerContext, "location" | "basename" | "_match"> | Response
  > {
    let result: DataResult;

    if (!actionMatch.route.action && !actionMatch.route.lazy) {
      let error = getInternalRouterError(405, {
        method: request.method,
        pathname: new URL(request.url).pathname,
        routeId: actionMatch.route.id,
      });
      if (isRouteRequest) {
        throw error;
      }
      result = {
        type: ResultType.error,
        error,
      };
    } else {
      let dsMatches = getTargetedDataStrategyMatches(
        mapRouteProperties,
        manifest,
        request,
        location,
        matches,
        actionMatch,
        [],
        requestContext,
      );

      let results = await callDataStrategy(
        request,
        location,
        dsMatches,
        isRouteRequest,
        requestContext,
        dataStrategy,
      );
      result = results[actionMatch.route.id];

      if (request.signal.aborted) {
        throwStaticHandlerAbortedError(request, isRouteRequest);
      }
    }

    if (isRedirectResult(result)) {
      // Uhhhh - this should never happen, we should always throw these from
      // callLoaderOrAction, but the type narrowing here keeps TS happy and we
      // can get back on the "throw all redirect responses" train here should
      // this ever happen :/
      throw new Response(null, {
        status: result.response.status,
        headers: {
          Location: result.response.headers.get("Location")!,
        },
      });
    }

    if (isRouteRequest) {
      // Note: This should only be non-Response values if we get here, since
      // isRouteRequest should throw any Response received in callLoaderOrAction
      if (isErrorResult(result)) {
        throw result.error;
      }

      return {
        matches: [actionMatch],
        loaderData: {},
        actionData: { [actionMatch.route.id]: result.data },
        errors: null,
        // Note: statusCode + headers are unused here since queryRoute will
        // return the raw Response or value
        statusCode: 200,
        loaderHeaders: {},
        actionHeaders: {},
      };
    }

    if (skipRevalidation) {
      if (isErrorResult(result)) {
        let boundaryMatch = skipLoaderErrorBubbling
          ? actionMatch
          : findNearestBoundary(matches, actionMatch.route.id);

        return {
          statusCode: isRouteErrorResponse(result.error)
            ? result.error.status
            : result.statusCode != null
              ? result.statusCode
              : 500,
          actionData: null,
          actionHeaders: {
            ...(result.headers
              ? { [actionMatch.route.id]: result.headers }
              : {}),
          },
          matches,
          loaderData: {},
          errors: {
            [boundaryMatch.route.id]: result.error,
          },
          loaderHeaders: {},
        };
      } else {
        return {
          actionData: {
            [actionMatch.route.id]: result.data,
          },
          actionHeaders: result.headers
            ? { [actionMatch.route.id]: result.headers }
            : {},
          matches,
          loaderData: {},
          errors: null,
          statusCode: result.statusCode || 200,
          loaderHeaders: {},
        };
      }
    }

    // Create a GET request for the loaders
    let loaderRequest = new Request(request.url, {
      headers: request.headers,
      redirect: request.redirect,
      signal: request.signal,
    });

    if (isErrorResult(result)) {
      // Store off the pending error - we use it to determine which loaders
      // to call and will commit it when we complete the navigation
      let boundaryMatch = skipLoaderErrorBubbling
        ? actionMatch
        : findNearestBoundary(matches, actionMatch.route.id);

      let handlerContext = await loadRouteData(
        loaderRequest,
        location,
        matches,
        requestContext,
        dataStrategy,
        skipLoaderErrorBubbling,
        null,
        filterMatchesToLoad,
        [boundaryMatch.route.id, result],
      );

      // action status codes take precedence over loader status codes
      return {
        ...handlerContext,
        statusCode: isRouteErrorResponse(result.error)
          ? result.error.status
          : result.statusCode != null
            ? result.statusCode
            : 500,
        actionData: null,
        actionHeaders: {
          ...(result.headers ? { [actionMatch.route.id]: result.headers } : {}),
        },
      };
    }

    let handlerContext = await loadRouteData(
      loaderRequest,
      location,
      matches,
      requestContext,
      dataStrategy,
      skipLoaderErrorBubbling,
      null,
      filterMatchesToLoad,
    );

    return {
      ...handlerContext,
      actionData: {
        [actionMatch.route.id]: result.data,
      },
      // action status codes take precedence over loader status codes
      ...(result.statusCode ? { statusCode: result.statusCode } : {}),
      actionHeaders: result.headers
        ? { [actionMatch.route.id]: result.headers }
        : {},
    };
  }

  async function loadRouteData(
    request: Request,
    location: Location,
    matches: DataRouteMatch[],
    requestContext: unknown,
    dataStrategy: DataStrategyFunction<unknown> | null,
    skipLoaderErrorBubbling: boolean,
    routeMatch: DataRouteMatch | null,
    filterMatchesToLoad: ((match: DataRouteMatch) => boolean) | null,
    pendingActionResult?: PendingActionResult,
  ): Promise<
    | Omit<
        StaticHandlerContext,
        "location" | "basename" | "actionData" | "actionHeaders" | "_match"
      >
    | Response
  > {
    let isRouteRequest = routeMatch != null;

    // Short circuit if we have no loaders to run (queryRoute())
    if (
      isRouteRequest &&
      !routeMatch?.route.loader &&
      !routeMatch?.route.lazy
    ) {
      throw getInternalRouterError(400, {
        method: request.method,
        pathname: new URL(request.url).pathname,
        routeId: routeMatch?.route.id,
      });
    }

    let dsMatches: DataStrategyMatch[];
    if (routeMatch) {
      dsMatches = getTargetedDataStrategyMatches(
        mapRouteProperties,
        manifest,
        request,
        location,
        matches,
        routeMatch,
        [],
        requestContext,
      );
    } else {
      let maxIdx =
        pendingActionResult && isErrorResult(pendingActionResult[1])
          ? // Up to but not including the boundary
            matches.findIndex((m) => m.route.id === pendingActionResult[0]) - 1
          : undefined;

      let pattern = getRoutePattern(matches);
      dsMatches = matches.map((match, index) => {
        if (maxIdx != null && index > maxIdx) {
          return getDataStrategyMatch(
            mapRouteProperties,
            manifest,
            request,
            location,
            pattern,
            match,
            [],
            requestContext,
            false,
          );
        }

        return getDataStrategyMatch(
          mapRouteProperties,
          manifest,
          request,
          location,
          pattern,
          match,
          [],
          requestContext,
          (match.route.loader || match.route.lazy) != null &&
            (!filterMatchesToLoad || filterMatchesToLoad(match)),
        );
      });
    }

    // Short circuit if we have no loaders to run, unless there's a custom dataStrategy
    // since they may have different revalidation rules (i.e., single fetch)
    if (!dataStrategy && !dsMatches.some((m) => m.shouldLoad)) {
      return {
        matches,
        loaderData: {},
        errors:
          pendingActionResult && isErrorResult(pendingActionResult[1])
            ? {
                [pendingActionResult[0]]: pendingActionResult[1].error,
              }
            : null,
        statusCode: 200,
        loaderHeaders: {},
      };
    }

    let results = await callDataStrategy(
      request,
      location,
      dsMatches,
      isRouteRequest,
      requestContext,
      dataStrategy,
    );

    if (request.signal.aborted) {
      throwStaticHandlerAbortedError(request, isRouteRequest);
    }

    // Process and commit output from loaders
    let handlerContext = processRouteLoaderData(
      matches,
      results,
      pendingActionResult,
      true,
      skipLoaderErrorBubbling,
    );

    return {
      ...handlerContext,
      matches,
    };
  }

  // Utility wrapper for calling dataStrategy server-side without having to
  // pass around the manifest, mapRouteProperties, etc.
  async function callDataStrategy(
    request: Request,
    location: Location,
    matches: DataStrategyMatch[],
    isRouteRequest: boolean,
    requestContext: unknown,
    dataStrategy: DataStrategyFunction<unknown> | null,
  ): Promise<Record<string, DataResult>> {
    let results = await callDataStrategyImpl(
      dataStrategy || defaultDataStrategy,
      request,
      location,
      matches,
      null,
      "static",
      requestContext,
      true,
    );

    let dataResults: Record<string, DataResult> = {};
    await Promise.all(
      matches.map(async (match) => {
        if (!(match.route.id in results)) {
          return;
        }
        let result = results[match.route.id];
        if (isRedirectDataStrategyResult(result)) {
          let response = result.result as Response;
          // Throw redirects and let the server handle them with an HTTP redirect
          throw normalizeRelativeRoutingRedirectResponse(
            response,
            request,
            match.route.id,
            matches,
            basename,
          );
        }

        // For SSR single-route requests, we want to hand Responses back
        // directly, as well as upgrade data() calls to Response instances
        // (this allows utilities using data() and be shared between normal and
        // resource routes).
        if (isRouteRequest) {
          if (isResponse(result.result)) {
            throw result;
          } else if (isDataWithResponseInit(result.result)) {
            // Upgrade `data()` to `Response` so utilities using `data()` can be
            // shared between resource and non-resource routes
            throw dataWithResponseInitToResponse(result.result);
          }
        }

        dataResults[match.route.id] =
          await convertDataStrategyResultToDataResult(result);
      }),
    );
    return dataResults;
  }

  return {
    dataRoutes,
    get _matchCost() {
      return dataRouteMatcher instanceof V6RegExMatcher
        ? dataRouteMatcher.matchCost
        : undefined;
    },
    match,
    // Every redirect the handler returns or throws gets the same external
    // navigation check, whichever path produced it: a loader or action,
    // middleware, an error render, or lazily loaded route properties
    query: (request, opts) =>
      withRedirectCheck(request, () => query(request, opts)),
    queryRoute: (request, opts) =>
      withRedirectCheck(request, () => queryRoute(request, opts)),
  };
}

//#endregion

////////////////////////////////////////////////////////////////////////////////
//#region Helpers
////////////////////////////////////////////////////////////////////////////////

/**
 * Given an existing StaticHandlerContext and an error thrown at render time,
 * provide an updated StaticHandlerContext suitable for a second SSR render
 *
 * @category Utils
 */
export function getStaticContextFromError(
  routes: DataRouteObject[],
  handlerContext: StaticHandlerContext,
  error: any,
  boundaryId?: string,
): StaticHandlerContext {
  let errorBoundaryId =
    boundaryId || handlerContext._deepestRenderedBoundaryId || routes[0].id;
  return {
    ...handlerContext,
    statusCode: isRouteErrorResponse(error) ? error.status : 500,
    errors: {
      [errorBoundaryId]: error,
    },
  };
}

function throwStaticHandlerAbortedError(
  request: Request,
  isRouteRequest: boolean,
) {
  if (request.signal.reason !== undefined) {
    throw request.signal.reason;
  }

  let method = isRouteRequest ? "queryRoute" : "query";
  throw new Error(
    `${method}() call aborted without an \`AbortSignal.reason\`: ${request.method} ${request.url}`,
  );
}

function isSubmissionNavigation(
  opts: BaseNavigateOrFetchOptions,
): opts is SubmissionNavigateOptions {
  return (
    opts != null &&
    (("formData" in opts && opts.formData != null) ||
      ("body" in opts && opts.body !== undefined))
  );
}

function defaultNormalizePath(request: Request): Path {
  let url = new URL(request.url);
  return {
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
  };
}

function normalizeTo(
  location: Path,
  matches: DataRouteMatch[],
  basename: string,
  to: To | null,
  fromRouteId?: string,
  relative?: RelativeRoutingType,
) {
  let contextualMatches: DataRouteMatch[];
  let activeRouteMatch: DataRouteMatch | undefined;
  if (fromRouteId) {
    // Grab matches up to the calling route so our route-relative logic is
    // relative to the correct source route
    contextualMatches = [];
    for (let match of matches) {
      contextualMatches.push(match);
      if (match.route.id === fromRouteId) {
        activeRouteMatch = match;
        break;
      }
    }
  } else {
    contextualMatches = matches;
    activeRouteMatch = matches[matches.length - 1];
  }

  // Resolve the relative path
  let path = resolveTo(
    to ? to : ".",
    getResolveToMatches(contextualMatches),
    stripBasename(location.pathname, basename) || location.pathname,
    relative === "path",
  );

  // When `to` is not specified we inherit search/hash from the current
  // location, unlike when to="." and we just inherit the path.
  // See https://github.com/remix-run/remix/issues/927
  if (to == null) {
    path.search = location.search;
    path.hash = location.hash;
  }

  // Account for `?index` params when routing to the current location
  if ((to == null || to === "" || to === ".") && activeRouteMatch) {
    let nakedIndex = hasNakedIndexQuery(path.search);
    if (activeRouteMatch.route.index && !nakedIndex) {
      // Add one when we're targeting an index route
      path.search = path.search
        ? path.search.replace(/^\?/, "?index&")
        : "?index";
    } else if (!activeRouteMatch.route.index && nakedIndex) {
      // Remove existing ones when we're not
      let params = new URLSearchParams(path.search);
      let indexValues = params.getAll("index");
      params.delete("index");
      indexValues.filter((v) => v).forEach((v) => params.append("index", v));
      let qs = params.toString();
      path.search = qs ? `?${qs}` : "";
    }
  }

  // If we're operating within a basename, prepend it to the pathname.
  if (basename !== "/") {
    path.pathname = prependBasename({ basename, pathname: path.pathname });
  }

  return createPath(path);
}

function normalizeMask(
  mask: To,
  currentMask: Path | undefined,
  basename: string,
): Path {
  let maskPathname =
    typeof mask === "string" ? parsePath(mask).pathname : mask.pathname;
  if (maskPathname && PROTOCOL_RELATIVE_URL_REGEX.test(maskPathname)) {
    throw new Error("External navigation is not allowed");
  }
  // A cross-origin absolute mask is rejected by the caller, which validates
  // the original mask against the router's origin
  return resolveMask(
    mask,
    currentMask
      ? (stripBasename(currentMask.pathname, basename) ?? currentMask.pathname)
      : undefined,
    basename,
  );
}

// Normalize navigation options by converting formMethod=GET formData objects to
// URLSearchParams so they behave identically to links with query params
function normalizeNavigateOptions(
  isFetcher: boolean,
  path: string,
  opts?: BaseNavigateOrFetchOptions,
): {
  path: string;
  submission?: Submission;
  error?: ErrorResponseImpl;
} {
  // Return location verbatim on non-submission navigations
  if (!opts || !isSubmissionNavigation(opts)) {
    return { path };
  }

  if (opts.formMethod && !isValidMethod(opts.formMethod)) {
    return {
      path,
      error: getInternalRouterError(405, { method: opts.formMethod }),
    };
  }

  let getInvalidBodyError = () => ({
    path,
    error: getInternalRouterError(400, { type: "invalid-body" }),
  });

  // Create a Submission on non-GET navigations
  let rawFormMethod = opts.formMethod || "get";
  let formMethod = rawFormMethod.toUpperCase() as FormMethod;
  let formAction = stripHashFromPath(path);

  if (opts.body !== undefined) {
    if (opts.formEncType === "text/plain") {
      // text only support POST/PUT/PATCH/DELETE submissions
      if (!isMutationMethod(formMethod)) {
        return getInvalidBodyError();
      }

      let text =
        typeof opts.body === "string"
          ? opts.body
          : opts.body instanceof FormData ||
              opts.body instanceof URLSearchParams
            ? // https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#plain-text-form-data
              Array.from(opts.body.entries()).reduce((acc, [name, value]) => {
                let fieldValue = typeof value === "string" ? value : value.name;
                return `${acc}${name}=${fieldValue}\n`;
              }, "")
            : String(opts.body);

      return {
        path,
        submission: {
          formMethod,
          formAction,
          formEncType: opts.formEncType,
          formData: undefined,
          json: undefined,
          text,
        },
      };
    } else if (opts.formEncType === "application/json") {
      // json only supports POST/PUT/PATCH/DELETE submissions
      if (!isMutationMethod(formMethod)) {
        return getInvalidBodyError();
      }

      try {
        let json =
          typeof opts.body === "string" ? JSON.parse(opts.body) : opts.body;

        return {
          path,
          submission: {
            formMethod,
            formAction,
            formEncType: opts.formEncType,
            formData: undefined,
            json,
            text: undefined,
          },
        };
      } catch {
        return getInvalidBodyError();
      }
    }
  }

  invariant(
    typeof FormData === "function",
    "FormData is not available in this environment",
  );

  let searchParams: URLSearchParams;
  let formData: FormData;

  if (opts.formData) {
    searchParams = convertFormDataToSearchParams(opts.formData);
    formData = opts.formData;
  } else if (opts.body instanceof FormData) {
    searchParams = convertFormDataToSearchParams(opts.body);
    formData = opts.body;
  } else if (opts.body instanceof URLSearchParams) {
    searchParams = opts.body;
    formData = convertSearchParamsToFormData(searchParams);
  } else if (opts.body == null) {
    searchParams = new URLSearchParams();
    formData = new FormData();
  } else {
    try {
      searchParams = new URLSearchParams(opts.body);
      formData = convertSearchParamsToFormData(searchParams);
    } catch {
      return getInvalidBodyError();
    }
  }

  let submission: Submission = {
    formMethod,
    formAction,
    formEncType:
      (opts && opts.formEncType) || "application/x-www-form-urlencoded",
    formData,
    json: undefined,
    text: undefined,
  };

  if (isMutationMethod(submission.formMethod)) {
    return { path, submission };
  }

  // Flatten submission onto URLSearchParams for GET submissions
  let parsedPath = parsePath(path);
  // On GET navigation submissions we can drop the ?index param from the
  // resulting location since all loaders will run.  But fetcher GET submissions
  // only run a single loader so we need to preserve any incoming ?index params
  if (isFetcher && parsedPath.search && hasNakedIndexQuery(parsedPath.search)) {
    searchParams.append("index", "");
  }
  parsedPath.search = `?${searchParams}`;

  return { path: createPath(parsedPath), submission };
}

function getMatchesToLoad(
  request: Request,
  scopedContext: unknown,
  mapRouteProperties: MapRoutePropertiesFunction,
  manifest: RouteManifest,
  history: History,
  state: RouterState,
  matches: DataRouteMatch[],
  submission: Submission | undefined,
  location: Location,
  lazyRoutePropertiesToSkip: string[],
  initialHydration: boolean,
  isRevalidationRequired: boolean,
  cancelledFetcherLoads: Set<string>,
  fetchersQueuedForDeletion: Set<string>,
  fetchLoadMatches: Map<string, FetchLoadMatch>,
  fetchRedirectIds: Set<string>,
  dataRouteMatcher: DataRouteMatcher,
  pendingActionResult?: PendingActionResult,
  callSiteDefaultShouldRevalidate?: boolean,
  hmrRouteIds?: Set<string>,
): {
  dsMatches: DataStrategyMatch[];
  revalidatingFetchers: RevalidatingFetcher[];
} {
  let actionResult = pendingActionResult
    ? isErrorResult(pendingActionResult[1])
      ? pendingActionResult[1].error
      : pendingActionResult[1].data
    : undefined;
  let currentUrl = history.createURL(state.location);
  let nextUrl = history.createURL(location);

  // Pick navigation matches that are net-new or qualify for revalidation
  let maxIdx: number | undefined;
  if (initialHydration && state.errors) {
    // On initial hydration, only consider matches up to _and including_ the boundary.
    // This is inclusive to handle cases where a server loader ran successfully,
    // a child server loader bubbled up to this route, but this route has
    // `clientLoader.hydrate` so we want to still run the `clientLoader` so that
    // we have a complete version of `loaderData`
    let boundaryId = Object.keys(state.errors)[0];
    maxIdx = matches.findIndex((m) => m.route.id === boundaryId);
  } else if (pendingActionResult && isErrorResult(pendingActionResult[1])) {
    // If an action threw an error, we call loaders up to, but not including the
    // boundary
    let boundaryId = pendingActionResult[0];
    maxIdx = matches.findIndex((m) => m.route.id === boundaryId) - 1;
  }

  // Don't revalidate loaders by default after action 4xx/5xx responses
  // when the flag is enabled.  They can still opt-into revalidation via
  // `shouldRevalidate` via `actionResult`
  let actionStatus = pendingActionResult
    ? pendingActionResult[1].statusCode
    : undefined;
  let shouldSkipRevalidation = actionStatus && actionStatus >= 400;

  let baseShouldRevalidateArgs = {
    currentUrl,
    currentParams: state.matches[0]?.params || {},
    nextUrl,
    nextParams: matches[0].params,
    ...submission,
    actionResult,
    actionStatus,
  };

  let pattern = getRoutePattern(matches);
  let dsMatches: DataStrategyMatch[] = matches.map((match, index) => {
    let { route } = match;

    // For these cases we don't let the user have control via shouldRevalidate
    // and we either force the loader to run or not run
    let forceShouldLoad: boolean | null = null;

    if (maxIdx != null && index > maxIdx) {
      // Don't call loaders below the boundary
      forceShouldLoad = false;
    } else if (route.lazy) {
      // We haven't loaded this route yet so we don't know if it's got a loader!
      forceShouldLoad = true;
    } else if (!routeHasLoaderOrMiddleware(route)) {
      // Nothing to load!
      forceShouldLoad = false;
    } else if (initialHydration) {
      // Only run on hydration if this is a hydrating `clientLoader`
      let { shouldLoad } = getRouteHydrationStatus(
        route,
        state.loaderData,
        state.errors,
      );
      forceShouldLoad = shouldLoad;
    } else if (isNewLoader(state.loaderData, state.matches[index], match)) {
      // Always call the loader on new route instances
      forceShouldLoad = true;
    } else if (hmrRouteIds?.has(route.id)) {
      // Call the loader of a route updated by HMR
      forceShouldLoad = true;
    }

    if (forceShouldLoad !== null) {
      return getDataStrategyMatch(
        mapRouteProperties,
        manifest,
        request,
        location,
        pattern,
        match,
        lazyRoutePropertiesToSkip,
        scopedContext,
        forceShouldLoad,
      );
    }

    // This is the default implementation for when we revalidate.  If the route
    // provides it's own implementation, then we give them full control but
    // provide this value so they can leverage it if needed after they check
    // their own specific use cases
    let defaultShouldRevalidate = false;
    if (typeof callSiteDefaultShouldRevalidate === "boolean") {
      // Use call-site value verbatim if provided
      defaultShouldRevalidate = callSiteDefaultShouldRevalidate;
    } else if (shouldSkipRevalidation) {
      // Skip due to 4xx/5xx action result
      defaultShouldRevalidate = false;
    } else if (isRevalidationRequired) {
      // Forced revalidation due to submission, useRevalidator, or X-Remix-Revalidate
      defaultShouldRevalidate = true;
    } else if (
      currentUrl.pathname + currentUrl.search ===
      nextUrl.pathname + nextUrl.search
    ) {
      // Same URL - mimic a hard reload
      defaultShouldRevalidate = true;
    } else if (currentUrl.search !== nextUrl.search) {
      // Search params affect all loaders
      defaultShouldRevalidate = true;
    } else if (isNewRouteInstance(state.matches[index], match)) {
      defaultShouldRevalidate = true;
    }

    let shouldRevalidateArgs = {
      ...baseShouldRevalidateArgs,
      defaultShouldRevalidate,
    };
    let shouldLoad = shouldRevalidateLoader(match, shouldRevalidateArgs);
    return getDataStrategyMatch(
      mapRouteProperties,
      manifest,
      request,
      location,
      pattern,
      match,
      lazyRoutePropertiesToSkip,
      scopedContext,
      shouldLoad,
      shouldRevalidateArgs,
      callSiteDefaultShouldRevalidate,
    );
  });

  // Pick fetcher.loads that need to be revalidated
  let revalidatingFetchers: RevalidatingFetcher[] = [];
  fetchLoadMatches.forEach((f, key) => {
    // Don't revalidate:
    //  - on initial hydration (shouldn't be any fetchers then anyway)
    //  - if fetcher won't be present in the subsequent render (was unmounted but persisted)
    //  - during route discovery, when re-matching could target a fallback splat
    if (
      initialHydration ||
      !matches.some((m) => m.route.id === f.routeId) ||
      fetchersQueuedForDeletion.has(key) ||
      f.isDiscovering
    ) {
      return;
    }

    let fetcher = state.fetchers.get(key);
    let isMidInitialLoad =
      fetcher && fetcher.state !== "idle" && fetcher.data === undefined;
    let fetcherMatches = dataRouteMatcher.match(f.path);

    // If the fetcher path no longer matches, push it in with null matches so
    // we can trigger a 404 in callLoadersAndMaybeResolveData.  Note this is
    // currently only a use-case for Remix HMR where the route tree can change
    // at runtime and remove a route previously loaded via a fetcher
    if (!fetcherMatches) {
      revalidatingFetchers.push({
        key,
        routeId: f.routeId,
        path: f.path,
        matches: null,
        match: null,
        request: null,
        controller: null,
      });
      return;
    }

    if (fetchRedirectIds.has(key)) {
      // Never trigger a revalidation of an actively redirecting fetcher
      return;
    }

    // Revalidating fetchers are decoupled from the route matches since they
    // load from a static href.  They revalidate based on explicit revalidation
    // (submission, useRevalidator, or X-Remix-Revalidate)
    let fetcherMatch = getTargetMatch(fetcherMatches, f.path);

    let fetchController = new AbortController();
    let fetchRequest = createClientSideRequest(
      history,
      f.path,
      fetchController.signal,
    );

    let fetcherDsMatches: DataStrategyMatch[] | null = null;

    if (cancelledFetcherLoads.has(key)) {
      // Always mark for revalidation if the fetcher was cancelled
      cancelledFetcherLoads.delete(key);
      fetcherDsMatches = getTargetedDataStrategyMatches(
        mapRouteProperties,
        manifest,
        fetchRequest,
        f.path,
        fetcherMatches,
        fetcherMatch,
        lazyRoutePropertiesToSkip,
        scopedContext,
      );
    } else if (isMidInitialLoad) {
      if (isRevalidationRequired) {
        // If the fetcher hasn't ever completed loading yet, then this isn't a
        // revalidation, it would just be a brand new load if an explicit
        // revalidation is required
        fetcherDsMatches = getTargetedDataStrategyMatches(
          mapRouteProperties,
          manifest,
          fetchRequest,
          f.path,
          fetcherMatches,
          fetcherMatch,
          lazyRoutePropertiesToSkip,
          scopedContext,
        );
      }
    } else {
      // Otherwise fall back on any user-defined shouldRevalidate, defaulting
      // to explicit revalidations only
      let defaultShouldRevalidate: boolean;
      if (typeof callSiteDefaultShouldRevalidate === "boolean") {
        // Use call-site value verbatim if provided
        defaultShouldRevalidate = callSiteDefaultShouldRevalidate;
      } else if (shouldSkipRevalidation) {
        defaultShouldRevalidate = false;
      } else {
        defaultShouldRevalidate = isRevalidationRequired;
      }

      let shouldRevalidateArgs: ShouldRevalidateFunctionArgs = {
        ...baseShouldRevalidateArgs,
        defaultShouldRevalidate,
      };
      if (shouldRevalidateLoader(fetcherMatch, shouldRevalidateArgs)) {
        fetcherDsMatches = getTargetedDataStrategyMatches(
          mapRouteProperties,
          manifest,
          fetchRequest,
          f.path,
          fetcherMatches,
          fetcherMatch,
          lazyRoutePropertiesToSkip,
          scopedContext,
          shouldRevalidateArgs,
        );
      }
    }

    if (fetcherDsMatches) {
      revalidatingFetchers.push({
        key,
        routeId: f.routeId,
        path: f.path,
        matches: fetcherDsMatches,
        match: fetcherMatch,
        request: fetchRequest,
        controller: fetchController,
      });
    }
  });

  return { dsMatches, revalidatingFetchers };
}

function routeHasLoaderOrMiddleware(route: RouteObject) {
  return (
    route.loader != null ||
    (route.middleware != null && route.middleware.length > 0)
  );
}

// Determine if a given route needs to be loaded during hydration and whether
// or not re should render the HydrateFallback.  The are usually tightly coupled
// except for when we are loading a route due to `loader.hydrate=true`, in which
// case we don't want to render a fallback
function getRouteHydrationStatus(
  route: DataRouteObject,
  loaderData: RouteData | null | undefined,
  errors: RouteData | null | undefined,
): { shouldLoad: boolean; renderFallback: boolean } {
  // We dunno if we have a loader - gotta find out!
  if (route.lazy) {
    return { shouldLoad: true, renderFallback: true };
  }

  // No loader or middleware, nothing to run
  if (!routeHasLoaderOrMiddleware(route)) {
    return { shouldLoad: false, renderFallback: false };
  }

  let hasData = loaderData != null && route.id in loaderData;
  let hasError = errors != null && errors[route.id] !== undefined;

  // Don't run if we error'd during SSR
  if (!hasData && hasError) {
    return { shouldLoad: false, renderFallback: false };
  }

  // Explicitly opting-in to running on hydration, only showing the fallback if
  // we don't have data
  if (typeof route.loader === "function" && route.loader.hydrate === true) {
    return { shouldLoad: true, renderFallback: !hasData };
  }

  // Otherwise, run if we're not yet initialized with anything
  let shouldLoad = !hasData && !hasError;
  return { shouldLoad, renderFallback: shouldLoad };
}

function isNewLoader(
  currentLoaderData: RouteData,
  currentMatch: DataRouteMatch,
  match: DataRouteMatch,
) {
  let isNew =
    // [a] -> [a, b]
    !currentMatch ||
    // [a, b] -> [a, c]
    match.route.id !== currentMatch.route.id;

  // Handle the case that we don't have data for a re-used route, potentially
  // from a prior error
  let isMissingData = !currentLoaderData.hasOwnProperty(match.route.id);

  // Always load if this is a net-new route or we don't yet have data
  return isNew || isMissingData;
}

function isNewRouteInstance(
  currentMatch: DataRouteMatch,
  match: DataRouteMatch,
) {
  let currentPath = currentMatch.route.path;
  return (
    // param change for this match, /users/123 -> /users/456
    currentMatch.pathname !== match.pathname ||
    // splat param changed, which is not present in match.path
    // e.g. /files/images/avatar.jpg -> files/finances.xls
    (currentPath != null &&
      currentPath.endsWith("*") &&
      currentMatch.params["*"] !== match.params["*"])
  );
}

function shouldRevalidateLoader(
  loaderMatch: DataRouteMatch,
  arg: ShouldRevalidateFunctionArgs,
) {
  if (loaderMatch.route.shouldRevalidate) {
    let routeChoice = loaderMatch.route.shouldRevalidate(arg);
    if (typeof routeChoice === "boolean") {
      return routeChoice;
    }
  }

  return arg.defaultShouldRevalidate;
}

function patchRoutesImpl(
  routeId: string | null,
  children: RouteObject[],
  dataRoutes: DataRoutes,
  manifest: RouteManifest,
  mapRouteProperties: MapRoutePropertiesFunction,
  allowElementMutations: boolean,
) {
  let childrenToPatch: DataRouteObject[];
  if (routeId) {
    let route = manifest[routeId];
    invariant(
      route,
      `No route found to patch children into: routeId = ${routeId}`,
    );
    if (!route.children) {
      route.children = [];
    }
    childrenToPatch = route.children;
  } else {
    childrenToPatch = dataRoutes.activeRoutes;
  }

  // Don't patch in routes we already know about so that `patch` is idempotent
  // to simplify user-land code. This is useful because we re-call the
  // `patchRoutesOnNavigation` function for matched routes with params.
  let uniqueChildren: RouteObject[] = [];
  let existingChildren: {
    existingRoute: RouteObject;
    newRoute: RouteObject;
  }[] = [];
  children.forEach((newRoute) => {
    let existingRoute = childrenToPatch.find((existingRoute) =>
      isSameRoute(newRoute, existingRoute),
    );
    if (existingRoute) {
      existingChildren.push({ existingRoute, newRoute });
    } else {
      uniqueChildren.push(newRoute);
    }
  });

  if (uniqueChildren.length > 0) {
    let newRoutes = convertRoutesToDataRoutes(
      uniqueChildren,
      mapRouteProperties,
      [routeId || "_", "patch", String(childrenToPatch?.length || "0")],
      manifest,
    );
    childrenToPatch.push(...newRoutes);
  }

  // When flag is enabled we allow mutations of elements on exiting routes
  if (allowElementMutations && existingChildren.length > 0) {
    for (let i = 0; i < existingChildren.length; i++) {
      let { existingRoute, newRoute } = existingChildren[i];
      let existingRouteTyped = existingRoute as RouteObject;
      // This likely ends up being a no-op since there's no need for Component->element
      // conversions since we're already dealing with elements here.  But kept for
      // safety and future proofing if we added any more logic to mapRouteProperties
      let [newRouteTyped] = convertRoutesToDataRoutes(
        [newRoute],
        mapRouteProperties,
        [], // Doesn't matter for mutated routes since they already have an id
        {}, // Don't touch the manifest here since we're updating in place
        true,
      ) as RouteObject[];
      Object.assign(existingRouteTyped, {
        element: newRouteTyped.element
          ? newRouteTyped.element
          : existingRouteTyped.element,
        errorElement: newRouteTyped.errorElement
          ? newRouteTyped.errorElement
          : existingRouteTyped.errorElement,
        hydrateFallbackElement: newRouteTyped.hydrateFallbackElement
          ? newRouteTyped.hydrateFallbackElement
          : existingRouteTyped.hydrateFallbackElement,
      });
    }
  }

  // If we are not in the middle of an HMR revalidation, provide a new identity
  // so when we `updateState` at the end of this navigation/fetch `router.routes`
  // will be a new identity and trigger a re-run of memoized `router.routes`
  // dependencies.
  if (!dataRoutes.hasHMRRoutes) {
    dataRoutes.setRoutes([...dataRoutes.activeRoutes]);
  }
}

function isSameRoute(
  newRoute: RouteObject,
  existingRoute: RouteObject,
): boolean {
  // Most optimal check is by id
  if (
    "id" in newRoute &&
    "id" in existingRoute &&
    newRoute.id === existingRoute.id
  ) {
    return true;
  }

  // Second is by pathing differences
  if (
    !(
      newRoute.index === existingRoute.index &&
      newRoute.path === existingRoute.path &&
      newRoute.caseSensitive === existingRoute.caseSensitive
    )
  ) {
    return false;
  }

  // Pathless layout routes are trickier since we need to check children.
  // If they have no children then they're the same as far as we can tell
  if (
    (!newRoute.children || newRoute.children.length === 0) &&
    (!existingRoute.children || existingRoute.children.length === 0)
  ) {
    return true;
  }

  // Otherwise, we look to see if every child in the new route is already
  // represented in the existing route's children
  return (
    newRoute.children?.every((aChild, i) =>
      existingRoute.children?.some((bChild) => isSameRoute(aChild, bChild)),
    ) ?? false
  );
}

const lazyRoutePropertyCache = new WeakMap<
  DataRouteObject,
  Partial<Record<keyof DataRouteObject, Promise<void>>>
>();

const loadLazyRouteProperty = ({
  key,
  route,
  manifest,
  mapRouteProperties,
}: {
  key: keyof DataRouteObject;
  route: DataRouteObject;
  manifest: RouteManifest;
  mapRouteProperties: MapRoutePropertiesFunction;
}): Promise<void> | undefined => {
  let routeToUpdate = manifest[route.id];
  invariant(routeToUpdate, "No route found in manifest");

  if (!routeToUpdate.lazy || typeof routeToUpdate.lazy !== "object") {
    return;
  }

  let lazyFn = routeToUpdate.lazy[key as keyof typeof routeToUpdate.lazy];

  if (!lazyFn) {
    return;
  }

  let cache = lazyRoutePropertyCache.get(routeToUpdate);
  if (!cache) {
    cache = {};
    lazyRoutePropertyCache.set(routeToUpdate, cache);
  }

  let cachedPromise = cache[key];
  if (cachedPromise) {
    return cachedPromise;
  }

  let propertyPromise = (async () => {
    let isUnsupported = isUnsupportedLazyRouteObjectKey(key);
    let staticRouteValue = routeToUpdate[key as keyof typeof routeToUpdate];
    let isStaticallyDefined = staticRouteValue !== undefined;

    if (isUnsupported) {
      warning(
        !isUnsupported,
        "Route property " +
          key +
          " is not a supported lazy route property. This property will be ignored.",
      );
      cache[key] = Promise.resolve();
    } else if (isStaticallyDefined) {
      warning(
        false,
        `Route "${routeToUpdate.id}" has a static property "${key}" ` +
          `defined. The lazy property will be ignored.`,
      );
    } else {
      let value = await lazyFn();
      if (value != null) {
        Object.assign(routeToUpdate, { [key]: value });
        Object.assign(routeToUpdate, mapRouteProperties(routeToUpdate));
      }
    }

    // Clean up lazy property and clean up lazy object if it's now empty
    if (typeof routeToUpdate.lazy === "object") {
      routeToUpdate.lazy[key as keyof typeof routeToUpdate.lazy] = undefined;
      if (
        Object.values(routeToUpdate.lazy).every((value) => value === undefined)
      ) {
        routeToUpdate.lazy = undefined;
      }
    }
  })();

  cache[key] = propertyPromise;
  propertyPromise.catch(() => {
    if (cache[key] === propertyPromise) {
      delete cache[key];
    }
  });
  return propertyPromise;
};

const lazyRouteFunctionCache = new WeakMap<DataRouteObject, Promise<void>>();

/**
 * Execute route.lazy functions to lazily load route modules (loader, action,
 * shouldRevalidate) and update the routeManifest in place which shares objects
 * with dataRoutes so those get updated as well.
 */
function loadLazyRoute(
  route: DataRouteObject,
  type: "loader" | "action",
  manifest: RouteManifest,
  mapRouteProperties: MapRoutePropertiesFunction,
  lazyRoutePropertiesToSkip?: string[],
): {
  lazyRoutePromise: Promise<void> | undefined;
  lazyHandlerPromise: Promise<void> | undefined;
} {
  let routeToUpdate = manifest[route.id];
  invariant(routeToUpdate, "No route found in manifest");

  if (!route.lazy) {
    return {
      lazyRoutePromise: undefined,
      lazyHandlerPromise: undefined,
    };
  }

  if (typeof route.lazy === "function") {
    // Check if we have a cached promise from a previous call
    let cachedPromise = lazyRouteFunctionCache.get(routeToUpdate);
    if (cachedPromise) {
      return {
        lazyRoutePromise: cachedPromise,
        lazyHandlerPromise: cachedPromise,
      };
    }

    // We use `.then` to chain additional logic to the lazy route promise so that
    // the consumer's lazy route logic is coupled to our logic for updating the
    // route in place in a single task. This ensures that the cached promise
    // contains all logic for managing the lazy route. This chained promise is
    // then awaited so that consumers of this function see the updated route.
    let lazyRoutePromise = (async () => {
      invariant(
        typeof route.lazy === "function",
        "No lazy route function found",
      );
      let lazyRoute = await route.lazy();
      // Here we update the route in place.  This should be safe because there's
      // no way we could yet be sitting on this route as we can't get there
      // without resolving lazy() first.
      //
      // This is different than the HMR "update" use-case where we may actively be
      // on the route being updated.  The main concern boils down to "does this
      // mutation affect any ongoing navigations or any current state.matches
      // values?".  If not, it should be safe to update in place.
      let routeUpdates: Record<string, any> = {};
      for (let lazyRouteProperty in lazyRoute) {
        let lazyValue = lazyRoute[lazyRouteProperty as keyof typeof lazyRoute];

        if (lazyValue === undefined) {
          continue;
        }

        let isUnsupported =
          isUnsupportedLazyRouteFunctionKey(lazyRouteProperty);
        let staticRouteValue =
          routeToUpdate[lazyRouteProperty as keyof typeof routeToUpdate];
        let isStaticallyDefined = staticRouteValue !== undefined;

        if (isUnsupported) {
          warning(
            !isUnsupported,
            "Route property " +
              lazyRouteProperty +
              " is not a supported property to be returned from a lazy route function. This property will be ignored.",
          );
        } else if (isStaticallyDefined) {
          warning(
            !isStaticallyDefined,
            `Route "${routeToUpdate.id}" has a static property "${lazyRouteProperty}" ` +
              `defined but its lazy function is also returning a value for this property. ` +
              `The lazy route property "${lazyRouteProperty}" will be ignored.`,
          );
        } else {
          routeUpdates[lazyRouteProperty] = lazyValue;
        }
      }

      // Mutate the route with the provided updates.  Do this first so we pass
      // the updated version to mapRouteProperties
      Object.assign(routeToUpdate, routeUpdates);

      // Mutate the route with framework-aware property updates (e.g.,
      // `Component`->`element` conversions) and remove the `lazy` function so
      // we don't resolve the lazy route again.
      Object.assign(routeToUpdate, {
        // To keep things framework agnostic, we use the provided `mapRouteProperties`
        // function to set framework-aware properties since the logic will
        // differ between frameworks.
        ...mapRouteProperties(routeToUpdate),
        lazy: undefined,
      });
    })();

    lazyRouteFunctionCache.set(routeToUpdate, lazyRoutePromise);

    // Clear rejected imports so future calls can retry. The error is handled
    // inside of `callLoaderOrAction`.
    lazyRoutePromise.catch(() => {
      if (lazyRouteFunctionCache.get(routeToUpdate) === lazyRoutePromise) {
        lazyRouteFunctionCache.delete(routeToUpdate);
      }
    });

    return {
      lazyRoutePromise,
      lazyHandlerPromise: lazyRoutePromise,
    };
  }

  let lazyKeys = Object.keys(route.lazy) as Array<keyof typeof route.lazy>;
  let lazyPropertyPromises: Array<Promise<void>> = [];
  let lazyHandlerPromise: Promise<void> | undefined = undefined;

  for (let key of lazyKeys) {
    if (lazyRoutePropertiesToSkip && lazyRoutePropertiesToSkip.includes(key)) {
      continue;
    }

    let promise = loadLazyRouteProperty({
      key,
      route,
      manifest,
      mapRouteProperties,
    });
    if (promise) {
      lazyPropertyPromises.push(promise);
      if (key === type) {
        lazyHandlerPromise = promise;
      }
    }
  }

  let lazyRoutePromise =
    lazyPropertyPromises.length > 0
      ? Promise.all(lazyPropertyPromises)
          // Ensure type is Promise<void>, not Promise<void[]>
          .then(() => {})
      : undefined;

  // Prevent unhandled rejection errors - handled inside of `callLoadOrAction`
  lazyRoutePromise?.catch(() => {});
  lazyHandlerPromise?.catch(() => {});

  return {
    lazyRoutePromise,
    lazyHandlerPromise,
  };
}

function isNonNullable<T>(value: T): value is NonNullable<T> {
  return value !== undefined;
}

function loadLazyMiddlewareForMatches(
  matches: DataRouteMatch[],
  manifest: RouteManifest,
  mapRouteProperties: MapRoutePropertiesFunction,
): Promise<void[]> | void {
  let promises: Promise<void>[] = matches
    .map(({ route }) => {
      if (typeof route.lazy !== "object" || !route.lazy.middleware) {
        return undefined;
      }

      return loadLazyRouteProperty({
        key: "middleware",
        route,
        manifest,
        mapRouteProperties,
      });
    })
    .filter(isNonNullable);

  return promises.length > 0 ? Promise.all(promises) : undefined;
}

// Default implementation of `dataStrategy` which fetches all loaders in parallel
async function defaultDataStrategy(
  args: DataStrategyFunctionArgs<unknown>,
): ReturnType<DataStrategyFunction<unknown>> {
  let matchesToLoad = args.matches.filter((m) => m.shouldLoad);
  let keyedResults: Record<string, DataStrategyResult> = {};
  let results = await Promise.all(matchesToLoad.map((m) => m.resolve()));
  results.forEach((result, i) => {
    keyedResults[matchesToLoad[i].route.id] = result;
  });
  return keyedResults;
}

// Middleware-enabled implementation of `dataStrategy` which calls middleware
// and fetches all loaders in parallel
async function defaultDataStrategyWithMiddleware(
  args: DataStrategyFunctionArgs<RouterContextProvider>,
): ReturnType<DataStrategyFunction<unknown>> {
  // Short circuit all the middleware logic if we have no middlewares
  if (!args.matches.some((m) => m.route.middleware)) {
    return defaultDataStrategy(args);
  }

  return runClientMiddlewarePipeline(args, () => defaultDataStrategy(args));
}

function runServerMiddlewarePipeline(
  args: (
    | LoaderFunctionArgs<RouterContextProvider>
    | ActionFunctionArgs<RouterContextProvider>
  ) & {
    // Don't use `DataStrategyFunctionArgs` directly so we can we reduce these
    // back from `DataStrategyMatch` to regular matches for use in the staticHandler
    matches: DataRouteMatch[];
  },
  handler: () => Promise<Response>,
  errorHandler: (
    error: unknown,
    routeId: string,
    nextResult: { value: Response } | undefined,
  ) => Promise<Response>,
): Promise<Response> {
  return runMiddlewarePipeline(
    args,
    handler,
    processResult,
    isResponse,
    errorHandler,
  );

  // Upgrade returned data() values to real Responses
  function processResult(result: any) {
    return isDataWithResponseInit(result)
      ? dataWithResponseInitToResponse(result)
      : result;
  }
}

function runClientMiddlewarePipeline(
  args: Omit<
    DataStrategyFunctionArgs<RouterContextProvider>,
    "fetcherKey" | "runClientMiddleware"
  >,
  handler: () => Promise<Record<string, DataStrategyResult>>,
): Promise<Record<string, DataStrategyResult>> {
  return runMiddlewarePipeline(
    args,
    handler,
    (r) => {
      // Throw any redirect responses to short circuit
      if (isRedirectResponse(r)) {
        throw r;
      }
      return r;
    },
    isDataStrategyResults,
    errorHandler,
  );

  // Handle error bubbling on the client
  async function errorHandler(
    error: unknown,
    routeId: string,
    nextResult: { value: Record<string, DataStrategyResult> } | undefined,
  ): Promise<Record<string, DataStrategyResult>> {
    if (nextResult) {
      return Object.assign(nextResult.value, {
        [routeId]: { type: "error", result: error },
      });
    } else {
      // We never even got to the handlers, so we might not have data for new routes.
      // Find the boundary at or above the source of the middleware error or the
      // highest route that needs to load - we can't render any UI below that since
      // we won't have valid loader data.
      let { matches } = args;
      let maxBoundaryIdx = Math.min(
        // Throwing route
        Math.max(
          matches.findIndex((m) => m.route.id === routeId),
          0,
        ),
        // or the shallowest route that needs to load data
        Math.max(
          matches.findIndex((m) => m.shouldCallHandler()),
          0,
        ),
      );

      let deepestRouteId = matches[maxBoundaryIdx].route.id;

      // Await lazy route promises before bubbling so any lazy error boundaries
      // have been loaded
      for (let match of matches.slice(0, maxBoundaryIdx + 1)) {
        try {
          await match._lazyPromises?.route;
        } catch {
          deepestRouteId = match.route.id;
          break;
        }
      }

      let boundaryRouteId = findNearestBoundary(matches, deepestRouteId).route
        .id;
      return {
        [boundaryRouteId]: { type: "error", result: error },
      };
    }
  }
}

async function runMiddlewarePipeline<Result>(
  args: (
    | LoaderFunctionArgs<RouterContextProvider>
    | ActionFunctionArgs<RouterContextProvider>
  ) & {
    // Don't use `DataStrategyFunctionArgs` directly so we can we reduce these
    // back from `DataStrategyMatch` to regular matches for use in the staticHandler
    matches: DataRouteMatch[];
  },
  // Handler to generate a Result in the leaf next() function
  handler: () => Promise<Result>,
  // Post-process any results returned from middlewares, used to upgrade returned
  // data() values to Responses on the server
  processResult: (r: Result) => Result,
  // A type predicate function to check if the values returned by the user without
  // a next() call is of the proper type.  If so we use it directly, otherwise we
  // call next() for them.
  isResult: (v: unknown) => v is Result,
  // Handle errors thrown by a middleware and return a Result to bubble up through
  // the parent next() call
  errorHandler: (
    error: unknown,
    routeId: string,
    nextResult: { value: Result } | undefined,
  ) => Promise<Result>,
): Promise<Result> {
  let { matches, ...dataFnArgs } = args;
  let tuples = matches.flatMap((m) =>
    m.route.middleware ? m.route.middleware.map((fn) => [m.route.id, fn]) : [],
  ) as [string, MiddlewareFunction<Result>][];

  let result = await callRouteMiddleware(
    dataFnArgs,
    tuples,
    handler,
    processResult,
    isResult,
    errorHandler,
  );
  return result;
}

async function callRouteMiddleware<Result>(
  args:
    | LoaderFunctionArgs<RouterContextProvider>
    | ActionFunctionArgs<RouterContextProvider>,
  middlewares: [string, MiddlewareFunction<Result>][],
  handler: () => Promise<Result>,
  processResult: (r: Result) => Result,
  isResult: (v: unknown) => v is Result,
  errorHandler: (
    error: unknown,
    routeId: string,
    pendingResult: { value: Result } | undefined,
  ) => Promise<Result>,
  idx = 0,
): Promise<Result> {
  let { request } = args;
  if (request.signal.aborted) {
    throw (
      request.signal.reason ??
      new Error(`Request aborted: ${request.method} ${request.url}`)
    );
  }

  let tuple = middlewares[idx];
  if (!tuple) {
    // We reached the end of our middlewares, call the handler
    let result = await handler();
    return result;
  }

  let [routeId, middleware] = tuple;
  let nextResult: { value: Result } | undefined;
  let next: MiddlewareNextFunction<Result> = async () => {
    if (nextResult) {
      throw new Error("You may only call `next()` once per middleware");
    }

    try {
      let result = await callRouteMiddleware(
        args,
        middlewares,
        handler,
        processResult,
        isResult,
        errorHandler,
        idx + 1,
      );

      nextResult = { value: result };
      return nextResult.value;
    } catch (error) {
      nextResult = { value: await errorHandler(error, routeId, nextResult) };
      return nextResult.value;
    }
  };

  try {
    let value = await middleware(args, next);
    let result = value != null ? processResult(value) : undefined;

    if (isResult(result)) {
      // Use short circuit values of the proper type without having called next()
      return result;
    } else if (nextResult) {
      // If they called next() but didn't return the response, we can bubble
      // it for them. This allows some minor syntactic sugar (or forgetfulness)
      // where you can grab the response to add a header without re-returning it
      return result ?? nextResult.value;
    } else {
      // Otherwise call next() for them
      nextResult = { value: await next() };
      return nextResult.value;
    }
  } catch (error) {
    let response = await errorHandler(error, routeId, nextResult);
    return response;
  }
}

function getDataStrategyMatchLazyPromises(
  mapRouteProperties: MapRoutePropertiesFunction,
  manifest: RouteManifest,
  request: Request,
  match: DataRouteMatch,
  lazyRoutePropertiesToSkip: string[],
): DataStrategyMatch["_lazyPromises"] {
  let lazyMiddlewarePromise = loadLazyRouteProperty({
    key: "middleware",
    route: match.route,
    manifest,
    mapRouteProperties,
  });

  let lazyRoutePromises = loadLazyRoute(
    match.route,
    isMutationMethod(request.method) ? "action" : "loader",
    manifest,
    mapRouteProperties,
    lazyRoutePropertiesToSkip,
  );

  return {
    middleware: lazyMiddlewarePromise,
    route: lazyRoutePromises.lazyRoutePromise,
    handler: lazyRoutePromises.lazyHandlerPromise,
  };
}

function getDataStrategyMatch(
  mapRouteProperties: MapRoutePropertiesFunction,
  manifest: RouteManifest,
  request: Request,
  path: To,
  pattern: string,
  match: DataRouteMatch,
  lazyRoutePropertiesToSkip: string[],
  scopedContext: unknown,
  shouldLoad: boolean,
  shouldRevalidateArgs: DataStrategyMatch["shouldRevalidateArgs"] = null,
  callSiteDefaultShouldRevalidate?: boolean,
): DataStrategyMatch {
  // The hope here is to avoid a breaking change to the resolve behavior.
  // Opt-ing into the `shouldCallHandler` API changes some nuanced behavior
  // around when resolve calls through to the handler
  let isUsingNewApi = false;

  let _lazyPromises = getDataStrategyMatchLazyPromises(
    mapRouteProperties,
    manifest,
    request,
    match,
    lazyRoutePropertiesToSkip,
  );

  return {
    ...match,
    _lazyPromises,
    shouldLoad,
    shouldRevalidateArgs,
    shouldCallHandler(defaultShouldRevalidate) {
      isUsingNewApi = true;
      if (!shouldRevalidateArgs) {
        return shouldLoad;
      }

      if (typeof callSiteDefaultShouldRevalidate === "boolean") {
        return shouldRevalidateLoader(match, {
          ...shouldRevalidateArgs,
          defaultShouldRevalidate: callSiteDefaultShouldRevalidate,
        });
      }

      if (typeof defaultShouldRevalidate === "boolean") {
        return shouldRevalidateLoader(match, {
          ...shouldRevalidateArgs,
          defaultShouldRevalidate,
        });
      }

      return shouldRevalidateLoader(match, shouldRevalidateArgs);
    },
    resolve(handlerOverride) {
      let { lazy, loader, middleware } = match.route;

      let callHandler =
        isUsingNewApi ||
        shouldLoad ||
        (handlerOverride &&
          !isMutationMethod(request.method) &&
          (lazy || loader));

      // For GET requests, if this match was marked `shouldLoad` due to a
      // middleware and it doesn't have a `loader` to run and no `lazy` to add
      // one, then we can just return undefined from the "loader" here
      let isMiddlewareOnlyRoute =
        middleware && middleware.length > 0 && !loader && !lazy;

      if (
        callHandler &&
        (isMutationMethod(request.method) || !isMiddlewareOnlyRoute)
      ) {
        return callLoaderOrAction({
          request,
          path,
          pattern,
          match,
          lazyHandlerPromise: _lazyPromises?.handler,
          lazyRoutePromise: _lazyPromises?.route,
          handlerOverride,
          scopedContext,
        });
      }
      return Promise.resolve({ type: ResultType.data, result: undefined });
    },
  };
}

function getTargetedDataStrategyMatches(
  mapRouteProperties: MapRoutePropertiesFunction,
  manifest: RouteManifest,
  request: Request,
  path: To,
  matches: DataRouteMatch[],
  targetMatch: DataRouteMatch,
  lazyRoutePropertiesToSkip: string[],
  scopedContext: unknown,
  shouldRevalidateArgs: DataStrategyMatch["shouldRevalidateArgs"] = null,
): DataStrategyMatch[] {
  return matches.map((match) => {
    if (match.route.id !== targetMatch.route.id) {
      // We don't use getDataStrategyMatch here because these are for actions/fetchers
      // where we should _never_ call the handler for any matches other than the target
      return {
        ...match,
        shouldLoad: false,
        shouldRevalidateArgs: shouldRevalidateArgs,
        shouldCallHandler: () => false,
        _lazyPromises: getDataStrategyMatchLazyPromises(
          mapRouteProperties,
          manifest,
          request,
          match,
          lazyRoutePropertiesToSkip,
        ),
        resolve: () => Promise.resolve({ type: "data", result: undefined }),
      };
    }

    return getDataStrategyMatch(
      mapRouteProperties,
      manifest,
      request,
      path,
      getRoutePattern(matches),
      match,
      lazyRoutePropertiesToSkip,
      scopedContext,
      true,
      shouldRevalidateArgs,
    );
  });
}

async function callDataStrategyImpl(
  dataStrategyImpl: DataStrategyFunction<unknown>,
  request: Request,
  path: To,
  matches: DataStrategyMatch[],
  fetcherKey: string | null,
  initiator: DataStrategyInitiator,
  scopedContext: unknown,
  isStaticHandler: boolean,
  navigationType: NavigationType | null = null,
): Promise<Record<string, DataStrategyResult>> {
  // Ensure all middleware is loaded before we start executing routes
  if (matches.some((m) => m._lazyPromises?.middleware)) {
    await Promise.all(matches.map((m) => m._lazyPromises?.middleware));
  }

  // Send all matches here to allow for a middleware-type implementation.
  // handler will be a no-op for unneeded routes and we filter those results
  // back out below.
  let dataStrategyArgs: Omit<
    DataStrategyFunctionArgs<unknown>,
    "fetcherKey" | "runClientMiddleware"
  > = {
    request,
    url: createDataFunctionUrl(request, path),
    pattern: getRoutePattern(matches),
    params: matches[0].params,
    context: scopedContext,
    matches,
    unstable_initiator: initiator,
    unstable_navigationType: initiator === "navigation" ? navigationType : null,
  };
  let runClientMiddleware = isStaticHandler
    ? () => {
        throw new Error(
          "You cannot call `runClientMiddleware()` from a static handler " +
            "`dataStrategy`. Middleware is run outside of `dataStrategy` during " +
            "SSR in order to bubble up the Response.  You can enable middleware " +
            "via the `respond` API in `query`/`queryRoute`",
        );
      }
    : (cb: DataStrategyFunction<RouterContextProvider>) => {
        let typedDataStrategyArgs =
          dataStrategyArgs as DataStrategyFunctionArgs<RouterContextProvider>;
        return runClientMiddlewarePipeline(typedDataStrategyArgs, () => {
          return cb({
            ...typedDataStrategyArgs,
            fetcherKey,
            runClientMiddleware: () => {
              throw new Error(
                "Cannot call `runClientMiddleware()` from within an " +
                  "`runClientMiddleware` handler",
              );
            },
          });
        });
      };

  let results = await dataStrategyImpl({
    ...dataStrategyArgs,
    fetcherKey,
    runClientMiddleware,
  });

  // Wait for all routes to load here but swallow the error since we want
  // it to bubble up from the `await loadRoutePromise` in `callLoaderOrAction` -
  // called from `match.resolve()`. We also ensure that all promises are
  // awaited so that we don't inadvertently leave any hanging promises.
  try {
    await Promise.all(
      matches.flatMap((m) => [
        m._lazyPromises?.handler,
        m._lazyPromises?.route,
      ]),
    );
  } catch {
    // No-op
  }

  return results;
}

// Default logic for calling a loader/action is the user has no specified a dataStrategy
async function callLoaderOrAction({
  request,
  path,
  pattern,
  match,
  lazyHandlerPromise,
  lazyRoutePromise,
  handlerOverride,
  scopedContext,
}: {
  request: Request;
  path: To;
  pattern: string;
  match: DataRouteMatch;
  lazyHandlerPromise: Promise<void> | undefined;
  lazyRoutePromise: Promise<void> | undefined;
  handlerOverride: Parameters<DataStrategyMatch["resolve"]>[0];
  scopedContext: unknown;
}): Promise<DataStrategyResult> {
  let result: DataStrategyResult;
  let onReject: (() => void) | undefined;
  let isAction = isMutationMethod(request.method);
  let type = isAction ? "action" : "loader";
  let runHandler = (
    handler: boolean | LoaderFunction<any> | ActionFunction<any>,
  ): Promise<DataStrategyResult> => {
    // Setup a promise we can race against so that abort signals short circuit
    let reject: () => void;
    // This will never resolve so safe to type it as Promise<DataStrategyResult> to
    // satisfy the function return value
    let abortPromise = new Promise<DataStrategyResult>((_, r) => (reject = r));
    onReject = () => reject();
    request.signal.addEventListener("abort", onReject);

    let actualHandler = (ctx?: unknown) => {
      if (typeof handler !== "function") {
        return Promise.reject(
          new Error(
            `You cannot call the handler for a route which defines a boolean ` +
              `"${type}" [routeId: ${match.route.id}]`,
          ),
        );
      }
      return handler(
        {
          request,
          url: createDataFunctionUrl(request, path),
          pattern,
          params: match.params,
          context: scopedContext,
        },
        ...(ctx !== undefined ? [ctx] : []),
      );
    };

    let handlerPromise: Promise<DataStrategyResult> = (async () => {
      try {
        let val = await (handlerOverride
          ? handlerOverride((ctx: unknown) => actualHandler(ctx))
          : actualHandler());
        return { type: "data", result: val };
      } catch (e) {
        return { type: "error", result: e };
      }
    })();

    return Promise.race([handlerPromise, abortPromise]);
  };

  try {
    let handler = isAction ? match.route.action : match.route.loader;

    // If we have a promise for a lazy route, await that first
    if (lazyHandlerPromise || lazyRoutePromise) {
      if (handler) {
        // Run statically defined handler in parallel with lazy route loading
        let handlerError;
        let [value] = await Promise.all([
          // If the handler throws, don't let it immediately bubble out,
          // since we need to let the lazy() execution finish so we know if this
          // route has a boundary that can handle the error
          runHandler(handler).catch((e) => {
            handlerError = e;
          }),
          // Ensure all lazy route promises are resolved before continuing
          lazyHandlerPromise,
          lazyRoutePromise,
        ]);
        if (handlerError !== undefined) {
          throw handlerError;
        }
        result = value!;
      } else {
        // Load lazy loader/action before running it
        await lazyHandlerPromise;

        let handler = isAction ? match.route.action : match.route.loader;
        if (handler) {
          // Handler still runs even if we got interrupted to maintain consistency
          // with un-abortable behavior of handler execution on non-lazy or
          // previously-lazy-loaded routes. We also ensure all lazy route
          // promises are resolved before continuing.
          [result] = await Promise.all([runHandler(handler), lazyRoutePromise]);
        } else if (type === "action") {
          let url = new URL(request.url);
          let pathname = url.pathname + url.search;
          throw getInternalRouterError(405, {
            method: request.method,
            pathname,
            routeId: match.route.id,
          });
        } else {
          // lazy route has no loader to run.  Await the lazy route module so a
          // rejected import (e.g. a failed dynamic chunk after a deploy) bubbles
          // up to the nearest error boundary instead of being swallowed on a
          // blank route.  Then short circuit so we don't hit the invariant below
          // that errors on returning undefined.
          await lazyRoutePromise;
          return { type: ResultType.data, result: undefined };
        }
      }
    } else if (!handler) {
      let url = new URL(request.url);
      let pathname = url.pathname + url.search;
      throw getInternalRouterError(404, {
        pathname,
      });
    } else {
      result = await runHandler(handler);
    }
  } catch (e) {
    // We should already be catching and converting normal handler executions to
    // Record<string, DataStrategyResult> and returning them, so anything that throws here is an
    // unexpected error we still need to wrap
    return { type: ResultType.error, result: e };
  } finally {
    if (onReject) {
      request.signal.removeEventListener("abort", onReject);
    }
  }

  return result;
}

async function parseResponseBody(response: Response) {
  let contentType = response.headers.get("Content-Type");

  // Check between word boundaries instead of startsWith() due to the last
  // paragraph of https://httpwg.org/specs/rfc9110.html#field.content-type
  if (contentType && /\bapplication\/json\b/.test(contentType)) {
    return response.body == null ? null : response.json();
  }

  return response.text();
}

async function convertDataStrategyResultToDataResult(
  dataStrategyResult: DataStrategyResult,
): Promise<DataResult> {
  let { result, type } = dataStrategyResult;

  if (isResponse(result)) {
    let data: any;

    try {
      data = await parseResponseBody(result);
    } catch (e) {
      return { type: ResultType.error, error: e };
    }

    if (type === ResultType.error) {
      return {
        type: ResultType.error,
        error: new ErrorResponseImpl(result.status, result.statusText, data),
        statusCode: result.status,
        headers: result.headers,
      };
    }

    return {
      type: ResultType.data,
      data,
      statusCode: result.status,
      headers: result.headers,
    };
  }

  if (type === ResultType.error) {
    if (isDataWithResponseInit(result)) {
      if (result.data instanceof Error) {
        return {
          type: ResultType.error,
          error: result.data,
          statusCode: result.init?.status,
          headers: result.init?.headers
            ? new Headers(result.init.headers)
            : undefined,
        };
      }

      // Convert thrown data() to ErrorResponse instances
      return {
        type: ResultType.error,
        error: dataWithResponseInitToErrorResponse(result),
        statusCode: result.init?.status,
        headers: result.init?.headers
          ? new Headers(result.init.headers)
          : undefined,
      };
    }

    return {
      type: ResultType.error,
      error: result,
      statusCode: isRouteErrorResponse(result) ? result.status : undefined,
    };
  }

  if (isDataWithResponseInit(result)) {
    return {
      type: ResultType.data,
      data: result.data,
      statusCode: result.init?.status,
      headers: result.init?.headers
        ? new Headers(result.init.headers)
        : undefined,
    };
  }

  return { type: ResultType.data, data: result };
}

// Throws if a redirect Response returned or thrown by `run` has a location
// that is external without being explicit, such as `///host` or `/\host`,
// even when it names the request's own host. A thrown Response stays thrown.
async function withRedirectCheck<T>(
  request: Request,
  run: () => Promise<T>,
): Promise<T> {
  let result: T;
  try {
    result = await run();
  } catch (error) {
    validateRedirectResponse(error, request);
    throw error;
  }
  validateRedirectResponse(result, request);
  return result;
}

function validateRedirectResponse(result: unknown, request: Request) {
  if (isRedirectResponse(result)) {
    let location = result.headers.get("Location")!;
    // The browser may resolve the location against a different origin than
    // the request URL (for example behind a proxy), so also apply the
    // origin-independent check that redirect() uses
    validateDocumentNavigationTarget(location);
    validateNavigationTarget(
      location,
      location,
      new URL(request.url),
      "allow-explicit",
    );
  }
}

// Support relative routing in internal redirects
function normalizeRelativeRoutingRedirectResponse(
  response: Response,
  request: Request,
  routeId: string,
  matches: DataRouteMatch[],
  basename: string,
) {
  let location = response.headers.get("Location");
  invariant(
    location,
    "Redirects returned/thrown from loaders/actions must have a Location header",
  );
  validateNavigationTarget(
    location,
    location,
    new URL(request.url),
    "allow-explicit",
  );

  if (!isAbsoluteUrl(location)) {
    let trimmedMatches = matches.slice(
      0,
      matches.findIndex((m) => m.route.id === routeId) + 1,
    );
    location = normalizeTo(
      new URL(request.url),
      trimmedMatches,
      basename,
      location,
    );
    response.headers.set("Location", location);
  }

  return response;
}

// Match Chrome's behavior:
// https://github.com/chromium/chromium/blob/216dbeb61db0c667e62082e5f5400a32d6983df3/content/public/common/url_utils.cc#L82
export const invalidProtocols = [
  "about:",
  "blob:",
  "chrome:",
  "chrome-untrusted:",
  "content:",
  "data:",
  "devtools:",
  "file:",
  "filesystem:",
  // eslint-disable-next-line no-script-url
  "javascript:",
];

export function hasInvalidProtocol(location: string): boolean {
  try {
    return invalidProtocols.includes(new URL(location).protocol);
  } catch {
    return false;
  }
}

function normalizeRedirectLocation(
  location: string,
  currentUrl: URL,
  basename: string,
  historyInstance: History,
): string {
  if (isAbsoluteUrl(location)) {
    // Strip off the protocol+origin for same-origin + same-basename absolute redirects
    let normalizedLocation = location;
    let url = PROTOCOL_RELATIVE_URL_REGEX.test(normalizedLocation)
      ? new URL(
          normalizeProtocolRelativeUrl(normalizedLocation, currentUrl.protocol),
        )
      : new URL(normalizedLocation);
    if (hasInvalidProtocol(url.toString())) {
      throw new Error("Invalid redirect location");
    }
    let isSameBasename = stripBasename(url.pathname, basename) != null;
    if (url.origin === currentUrl.origin && isSameBasename) {
      return removeDoubleSlashes(url.pathname) + url.search + url.hash;
    }
  }

  try {
    let url = historyInstance.createURL(location);
    if (hasInvalidProtocol(url.toString())) {
      throw new Error("Invalid redirect location");
    }
  } catch {}

  return location;
}

// Utility method for creating the Request instances for loaders/actions during
// client-side navigations and fetches.  During SSR we will always have a
// Request instance from the static handler (query/queryRoute)
function createClientSideRequest(
  history: History,
  location: string | Location,
  signal: AbortSignal,
  submission?: Submission,
): Request {
  let url = history.createURL(stripHashFromPath(location)).toString();
  let init: RequestInit = { signal };

  if (submission && isMutationMethod(submission.formMethod)) {
    let { formMethod, formEncType } = submission;
    // Didn't think we needed this but it turns out unlike other methods, patch
    // won't be properly normalized to uppercase and results in a 405 error.
    // See: https://fetch.spec.whatwg.org/#concept-method
    init.method = formMethod.toUpperCase();

    if (formEncType === "application/json") {
      init.headers = new Headers({ "Content-Type": formEncType });
      init.body = JSON.stringify(submission.json);
    } else if (formEncType === "text/plain") {
      // Content-Type is inferred (https://fetch.spec.whatwg.org/#dom-request)
      init.body = submission.text;
    } else if (
      formEncType === "application/x-www-form-urlencoded" &&
      submission.formData
    ) {
      // Content-Type is inferred (https://fetch.spec.whatwg.org/#dom-request)
      init.body = convertFormDataToSearchParams(submission.formData);
    } else {
      // Content-Type is inferred (https://fetch.spec.whatwg.org/#dom-request)
      init.body = submission.formData;
    }
  }

  return new Request(url, init);
}

function convertFormDataToSearchParams(formData: FormData): URLSearchParams {
  let searchParams = new URLSearchParams();

  for (let [key, value] of formData.entries()) {
    // https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#converting-an-entry-list-to-a-list-of-name-value-pairs
    searchParams.append(key, typeof value === "string" ? value : value.name);
  }

  return searchParams;
}

function convertSearchParamsToFormData(
  searchParams: URLSearchParams,
): FormData {
  let formData = new FormData();
  for (let [key, value] of searchParams.entries()) {
    formData.append(key, value);
  }
  return formData;
}

function processRouteLoaderData(
  matches: DataRouteMatch[],
  results: Record<string, DataResult>,
  pendingActionResult: PendingActionResult | undefined,
  isStaticHandler = false,
  skipLoaderErrorBubbling = false,
): {
  loaderData: RouterState["loaderData"];
  errors: RouterState["errors"] | null;
  statusCode: number;
  loaderHeaders: Record<string, Headers>;
} {
  // Fill in loaderData/errors from our loaders
  let loaderData: RouterState["loaderData"] = {};
  let errors: RouterState["errors"] | null = null;
  let statusCode: number | undefined;
  let foundError = false;
  let loaderHeaders: Record<string, Headers> = {};
  let pendingError =
    pendingActionResult && isErrorResult(pendingActionResult[1])
      ? pendingActionResult[1].error
      : undefined;

  // Process loader results into state.loaderData/state.errors
  matches.forEach((match) => {
    if (!(match.route.id in results)) {
      return;
    }
    let id = match.route.id;
    let result = results[id];
    invariant(
      !isRedirectResult(result),
      "Cannot handle redirect results in processLoaderData",
    );
    if (isErrorResult(result)) {
      let error = result.error;
      // If we have a pending action error, we report it at the highest-route
      // that throws a loader error, and then clear it out to indicate that
      // it was consumed
      if (pendingError !== undefined) {
        error = pendingError;
        pendingError = undefined;
      }

      errors = errors || {};

      if (skipLoaderErrorBubbling) {
        errors[id] = error;
      } else {
        // Look upwards from the matched route for the closest ancestor error
        // boundary, defaulting to the root match.  Prefer higher error values
        // if lower errors bubble to the same boundary
        let boundaryMatch = findNearestBoundary(matches, id);
        if (errors[boundaryMatch.route.id] == null) {
          errors[boundaryMatch.route.id] = error;
        }
      }

      // Clear our any prior loaderData for the throwing route
      if (!isStaticHandler) {
        loaderData[id] = ResetLoaderDataSymbol;
      }

      // Once we find our first (highest) error, we set the status code and
      // prevent deeper status codes from overriding
      if (!foundError) {
        foundError = true;
        statusCode = isRouteErrorResponse(result.error)
          ? result.error.status
          : 500;
      }
      if (result.headers) {
        loaderHeaders[id] = result.headers;
      }
    } else {
      loaderData[id] = result.data;
      // Error status codes always override success status codes, but if all
      // loaders are successful we take the deepest status code.
      if (result.statusCode && result.statusCode !== 200 && !foundError) {
        statusCode = result.statusCode;
      }
      if (result.headers) {
        loaderHeaders[id] = result.headers;
      }
    }
  });

  // If we didn't consume the pending action error (i.e., all loaders
  // resolved), then consume it here
  if (pendingError !== undefined && pendingActionResult) {
    errors = { [pendingActionResult[0]]: pendingError };
    // Clear out any loaderData for the throwing route
    if (pendingActionResult[2]) {
      loaderData[pendingActionResult[2]] = undefined;
    }
  }

  return {
    loaderData,
    errors,
    statusCode: statusCode || 200,
    loaderHeaders,
  };
}

function processLoaderData(
  state: RouterState,
  matches: DataRouteMatch[],
  results: Record<string, DataResult>,
  pendingActionResult: PendingActionResult | undefined,
  revalidatingFetchers: RevalidatingFetcher[],
  fetcherResults: Record<string, DataResult>,
  workingFetchers: Map<string, Fetcher>,
): {
  loaderData: RouterState["loaderData"];
  errors?: RouterState["errors"];
} {
  let { loaderData, errors } = processRouteLoaderData(
    matches,
    results,
    pendingActionResult,
  );

  // Process results from our revalidating fetchers
  revalidatingFetchers
    // Keep those with no matches so we can bubble their 404's, otherwise only
    // process fetchers that needed to load
    .filter((f) => !f.matches || f.matches.some((m) => m.shouldLoad))
    .forEach((rf) => {
      let { key, routeId, controller } = rf;
      if (controller && controller.signal.aborted) {
        // Nothing to do for aborted fetchers
        return;
      }

      let result = fetcherResults[key];
      invariant(result, "Did not find corresponding fetcher result");

      // Process fetcher non-redirect errors
      if (isErrorResult(result)) {
        let boundaryMatch = findNearestBoundary(state.matches, routeId);
        if (!(errors && errors[boundaryMatch.route.id])) {
          errors = {
            ...errors,
            [boundaryMatch.route.id]: result.error,
          };
        }
        workingFetchers.delete(key);
      } else if (isRedirectResult(result)) {
        // Should never get here, redirects should get processed above, but we
        // keep this to type narrow to a success result in the else
        invariant(false, "Unhandled fetcher revalidation redirect");
      } else {
        let doneFetcher = getDoneFetcher(result.data);
        workingFetchers.set(key, doneFetcher);
      }
    });

  return { loaderData, errors };
}

// Capture the current data for the matched routes so we can still reuse it for
// any loaders we skip (via `shouldRevalidate` or `dataStrategy`) if a concurrent
// fetcher removes it from `state.loaderData` (i.e., via an ancestor error)
// before this load completes the navigation.
function getReusedLoaderData(
  loaderData: RouteData,
  matches: DataRouteMatch[],
): RouteData {
  let reusedLoaderData: RouteData = {};
  matches.forEach((m) => {
    if (
      m.route.loader &&
      Object.prototype.hasOwnProperty.call(loaderData, m.route.id)
    ) {
      reusedLoaderData[m.route.id] = loaderData[m.route.id];
    }
  });
  return reusedLoaderData;
}

// Restore reused data that was removed from `currentLoaderData` while our
// loaders were running.  Routes below an error boundary don't keep their data.
function restoreReusedLoaderData(
  loaderData: RouteData,
  reusedLoaderData: RouteData,
  currentLoaderData: RouteData,
  matches: DataRouteMatch[],
  errors: RouteData | null | undefined,
) {
  for (let match of matches) {
    let id = match.route.id;
    if (
      Object.prototype.hasOwnProperty.call(reusedLoaderData, id) &&
      !Object.prototype.hasOwnProperty.call(loaderData, id) &&
      !Object.prototype.hasOwnProperty.call(currentLoaderData, id)
    ) {
      loaderData[id] = reusedLoaderData[id];
    }
    if (errors && Object.prototype.hasOwnProperty.call(errors, id)) {
      break;
    }
  }
}

function mergeLoaderData(
  loaderData: RouteData,
  newLoaderData: RouteData,
  matches: DataRouteMatch[],
  errors: RouteData | null | undefined,
): RouteData {
  // Start with all new entries that are not being reset
  let mergedLoaderData = Object.entries(newLoaderData)
    .filter(([, v]) => v !== ResetLoaderDataSymbol)
    .reduce((merged, [k, v]) => {
      merged[k] = v;
      return merged;
    }, {} as RouteData);

  // Preserve existing `loaderData` for routes not included in `newLoaderData` and
  // where a loader wasn't removed by HMR
  let preservedCount = 0;
  for (let match of matches) {
    let id = match.route.id;
    if (
      !newLoaderData.hasOwnProperty(id) &&
      loaderData.hasOwnProperty(id) &&
      match.route.loader
    ) {
      mergedLoaderData[id] = loaderData[id];
      preservedCount++;
    }

    if (errors && errors.hasOwnProperty(id)) {
      // Don't keep any loader data below the boundary
      break;
    }
  }

  // If no loaders produced new data and the merge retained every existing
  // entry, reuse the prior object so data context consumers aren't notified.
  // Don't reuse it after a loader ran, even if it returned the same reference.
  // When `newLoaderData` is empty, `mergedLoaderData` can only contain entries
  // preserved from `loaderData`, so a matching count means nothing was dropped.
  let canReuseLoaderData =
    Object.keys(newLoaderData).length === 0 &&
    preservedCount === Object.keys(loaderData).length;

  return canReuseLoaderData ? loaderData : mergedLoaderData;
}

function getActionDataForCommit(
  pendingActionResult: PendingActionResult | undefined,
) {
  if (!pendingActionResult) {
    return {};
  }
  return isErrorResult(pendingActionResult[1])
    ? {
        // Clear out prior actionData on errors
        actionData: {},
      }
    : {
        actionData: {
          [pendingActionResult[0]]: pendingActionResult[1].data,
        },
      };
}

// Find the nearest error boundary, looking upwards from the leaf route (or the
// route specified by routeId) for the closest ancestor error boundary,
// defaulting to the root match
export function findNearestBoundary(
  matches: DataRouteMatch[],
  routeId?: string,
): DataRouteMatch {
  let eligibleMatches = routeId
    ? matches.slice(0, matches.findIndex((m) => m.route.id === routeId) + 1)
    : [...matches];
  return (
    eligibleMatches
      .reverse()
      .find(
        (m) => m.route.ErrorBoundary != null || m.route.errorElement != null,
      ) || matches[0]
  );
}

function getShortCircuitMatches(routes: DataRouteObject[]): {
  matches: DataRouteMatch[];
  route: DataRouteObject;
} {
  // Prefer a root layout route if present, otherwise shim in a route object
  let route =
    routes.length === 1
      ? routes[0]
      : routes.find((r) => r.index || !r.path || r.path === "/") || {
          id: `__shim-error-route__`,
        };

  return {
    matches: [
      {
        params: {},
        pathname: "",
        pathnameBase: "",
        route,
      },
    ],
    route,
  };
}

function getInternalRouterError(
  status: number,
  {
    pathname,
    routeId,
    method,
    type,
    message,
  }: {
    pathname?: string;
    routeId?: string;
    method?: string;
    type?: "invalid-body";
    message?: string;
  } = {},
) {
  let statusText = "Unknown Server Error";
  let errorMessage = "Unknown @remix-run/router error";

  if (status === 400) {
    statusText = "Bad Request";
    if (method && pathname && routeId) {
      errorMessage =
        `You made a ${method} request to "${pathname}" but ` +
        `did not provide a \`loader\` for route "${routeId}", ` +
        `so there is no way to handle the request.`;
    } else if (type === "invalid-body") {
      errorMessage = "Unable to encode submission body";
    }
  } else if (status === 403) {
    statusText = "Forbidden";
    errorMessage = `Route "${routeId}" does not match URL "${pathname}"`;
  } else if (status === 404) {
    statusText = "Not Found";
    errorMessage = `No route matches URL "${pathname}"`;
  } else if (status === 405) {
    statusText = "Method Not Allowed";
    if (method && pathname && routeId) {
      errorMessage =
        `You made a ${method.toUpperCase()} request to "${pathname}" but ` +
        `did not provide an \`action\` for route "${routeId}", ` +
        `so there is no way to handle the request.`;
    } else if (method) {
      errorMessage = `Invalid request method "${method.toUpperCase()}"`;
    }
  }

  return new ErrorResponseImpl(
    status || 500,
    statusText,
    new Error(errorMessage),
    true,
  );
}

// Find any returned redirect errors, starting from the lowest match
function findRedirect(
  results: Record<string, DataResult>,
): { key: string; result: RedirectResult } | undefined {
  let entries = Object.entries(results);
  for (let i = entries.length - 1; i >= 0; i--) {
    let [key, result] = entries[i];
    if (isRedirectResult(result)) {
      return { key, result };
    }
  }
}

function stripHashFromPath(path: To) {
  let parsedPath = typeof path === "string" ? parsePath(path) : path;
  return createPath({ ...parsedPath, hash: "" });
}

function isHashChangeOnly(a: Location, b: Location): boolean {
  if (a.pathname !== b.pathname || a.search !== b.search) {
    return false;
  }

  if (a.hash === "") {
    // /page -> /page#hash
    return b.hash !== "";
  } else if (a.hash === b.hash) {
    // /page#hash -> /page#hash
    return true;
  } else if (b.hash !== "") {
    // /page#hash -> /page#other
    return true;
  }

  // If the hash is removed the browser will re-perform a request to the server
  // /page#hash -> /page
  return false;
}

function dataWithResponseInitToResponse<D>(
  data: DataWithResponseInit<D>,
): Response {
  return Response.json(data.data, data.init ?? undefined);
}

function dataWithResponseInitToErrorResponse<D>(
  data: DataWithResponseInit<D>,
): ErrorResponseImpl {
  return new ErrorResponseImpl(
    data.init?.status ?? 500,
    data.init?.statusText ?? "Internal Server Error",
    data.data,
  );
}

function isDataStrategyResults(
  result: unknown,
): result is Record<string, DataStrategyResult> {
  return (
    result != null &&
    typeof result === "object" &&
    Object.entries(result).every(
      ([key, value]) => typeof key === "string" && isDataStrategyResult(value),
    )
  );
}

function isDataStrategyResult(result: unknown): result is DataStrategyResult {
  return (
    result != null &&
    typeof result === "object" &&
    "type" in result &&
    "result" in result &&
    (result.type === ResultType.data || result.type === ResultType.error)
  );
}

function isRedirectDataStrategyResult(result: DataStrategyResult) {
  return (
    isResponse(result.result) && redirectStatusCodes.has(result.result.status)
  );
}
function isErrorResult(result: DataResult): result is ErrorResult {
  return result.type === ResultType.error;
}

function isRedirectResult(result?: DataResult): result is RedirectResult {
  return (result && result.type) === ResultType.redirect;
}

export function isDataWithResponseInit(
  value: any,
): value is DataWithResponseInit<unknown> {
  return (
    typeof value === "object" &&
    value != null &&
    "type" in value &&
    "data" in value &&
    "init" in value &&
    value.type === "DataWithResponseInit"
  );
}

export function isResponse(value: any): value is Response {
  return (
    value != null &&
    typeof value.status === "number" &&
    typeof value.statusText === "string" &&
    typeof value.headers === "object" &&
    typeof value.body !== "undefined"
  );
}

export function isRedirectStatusCode(statusCode: number): boolean {
  return redirectStatusCodes.has(statusCode);
}

export function isRedirectResponse(result: any): result is Response {
  return (
    isResponse(result) &&
    isRedirectStatusCode(result.status) &&
    result.headers.has("Location")
  );
}

function isValidMethod(method: string): method is FormMethod {
  return validRequestMethods.has(method.toUpperCase() as FormMethod);
}

export function isMutationMethod(method: string): method is MutationFormMethod {
  // TODO: This should probably check against GET and HEAD, and consider any other
  // method, including non-standard methods as mutations. We should also consider
  // allowing "non-standard" method through, right now we 405 on anything non-standard.
  return validMutationMethods.has(method.toUpperCase() as MutationFormMethod);
}

function hasNakedIndexQuery(search: string): boolean {
  return new URLSearchParams(search).getAll("index").some((v) => v === "");
}

function getTargetMatch(matches: DataRouteMatch[], location: Path | string) {
  let search =
    typeof location === "string" ? parsePath(location).search : location.search;
  if (
    matches[matches.length - 1].route.index &&
    hasNakedIndexQuery(search || "")
  ) {
    // Return the leaf index route when index is present
    return matches[matches.length - 1];
  }
  // Otherwise grab the deepest "path contributing" match (ignoring index and
  // pathless layout routes)
  let pathMatches = getPathContributingMatches(matches);
  return pathMatches[pathMatches.length - 1];
}

function getInstrumentationNavigateMeta(
  history: History,
  location: To,
  matches: DataRouteMatch[] | null,
): InstrumentationResultMeta {
  return {
    url: createDataFunctionUrl(history.createURL(location), location),
    pattern: matches ? getRoutePattern(matches) : "",
    params: matches?.[0]?.params ? { ...matches[0].params } : {},
  };
}

function getSubmissionFromNavigation(
  navigation: Navigation,
): Submission | undefined {
  let { formMethod, formAction, formEncType, text, formData, json } =
    navigation;
  if (!formMethod || !formAction || !formEncType) {
    return;
  }

  if (text != null) {
    return {
      formMethod,
      formAction,
      formEncType,
      formData: undefined,
      json: undefined,
      text,
    };
  } else if (formData != null) {
    return {
      formMethod,
      formAction,
      formEncType,
      formData,
      json: undefined,
      text: undefined,
    };
  } else if (json !== undefined) {
    return {
      formMethod,
      formAction,
      formEncType,
      formData: undefined,
      json,
      text: undefined,
    };
  }
}

function getLoadingNavigation(
  location: Location,
  matches: DataRouteMatch[],
  historyAction: NavigationType,
  submission?: Submission,
): NavigationStates["Loading"] {
  if (submission) {
    let navigation: NavigationStates["Loading"] = {
      state: "loading",
      location,
      matches,
      historyAction,
      formMethod: submission.formMethod,
      formAction: submission.formAction,
      formEncType: submission.formEncType,
      formData: submission.formData,
      json: submission.json,
      text: submission.text,
    };
    return navigation;
  } else {
    let navigation: NavigationStates["Loading"] = {
      state: "loading",
      location,
      matches,
      historyAction,
      formMethod: undefined,
      formAction: undefined,
      formEncType: undefined,
      formData: undefined,
      json: undefined,
      text: undefined,
    };
    return navigation;
  }
}

function getSubmittingNavigation(
  location: Location,
  matches: DataRouteMatch[],
  historyAction: NavigationType,
  submission: Submission,
): NavigationStates["Submitting"] {
  let navigation: NavigationStates["Submitting"] = {
    state: "submitting",
    location,
    matches,
    historyAction,
    formMethod: submission.formMethod,
    formAction: submission.formAction,
    formEncType: submission.formEncType,
    formData: submission.formData,
    json: submission.json,
    text: submission.text,
  };
  return navigation;
}

function getLoadingFetcher(
  submission?: Submission,
  data?: Fetcher["data"],
): FetcherStates["Loading"] {
  if (submission) {
    let fetcher: FetcherStates["Loading"] = {
      state: "loading",
      formMethod: submission.formMethod,
      formAction: submission.formAction,
      formEncType: submission.formEncType,
      formData: submission.formData,
      json: submission.json,
      text: submission.text,
      data,
    };
    return fetcher;
  } else {
    let fetcher: FetcherStates["Loading"] = {
      state: "loading",
      formMethod: undefined,
      formAction: undefined,
      formEncType: undefined,
      formData: undefined,
      json: undefined,
      text: undefined,
      data,
    };
    return fetcher;
  }
}

function getSubmittingFetcher(
  submission: Submission,
  existingFetcher?: Fetcher,
): FetcherStates["Submitting"] {
  let fetcher: FetcherStates["Submitting"] = {
    state: "submitting",
    formMethod: submission.formMethod,
    formAction: submission.formAction,
    formEncType: submission.formEncType,
    formData: submission.formData,
    json: submission.json,
    text: submission.text,
    data: existingFetcher ? existingFetcher.data : undefined,
  };
  return fetcher;
}

function getDoneFetcher(data: Fetcher["data"]): FetcherStates["Idle"] {
  let fetcher: FetcherStates["Idle"] = {
    state: "idle",
    formMethod: undefined,
    formAction: undefined,
    formEncType: undefined,
    formData: undefined,
    json: undefined,
    text: undefined,
    data,
  };
  return fetcher;
}

function restoreAppliedTransitions(
  _window: Window,
  transitions: Map<string, Set<string>>,
) {
  try {
    let sessionPositions = _window.sessionStorage.getItem(
      TRANSITIONS_STORAGE_KEY,
    );
    if (sessionPositions) {
      let json = JSON.parse(sessionPositions);
      for (let [k, v] of Object.entries(json || {})) {
        if (v && Array.isArray(v)) {
          transitions.set(k, new Set(v || []));
        }
      }
    }
  } catch {
    // no-op, use default empty object
  }
}

function persistAppliedTransitions(
  _window: Window,
  transitions: Map<string, Set<string>>,
) {
  if (transitions.size > 0) {
    let json: Record<string, string[]> = {};
    for (let [k, v] of transitions) {
      json[k] = [...v];
    }
    try {
      _window.sessionStorage.setItem(
        TRANSITIONS_STORAGE_KEY,
        JSON.stringify(json),
      );
    } catch (error) {
      warning(
        false,
        `Failed to save applied view transitions in sessionStorage (${error}).`,
      );
    }
  }
}

function createDeferred<T = unknown>() {
  let resolve!: (val?: T) => Promise<void>;
  let reject!: (error?: Error) => Promise<void>;
  let promise = new Promise<T>((res, rej) => {
    resolve = async (val?: T) => {
      res(val as T);
      try {
        await promise;
      } catch {}
    };
    reject = async (error?: Error) => {
      rej(error);
      try {
        await promise;
      } catch {}
    };
  });
  return {
    promise,
    resolve,
    reject,
  };
}
//#endregion
