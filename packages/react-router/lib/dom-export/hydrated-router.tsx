import * as React from "react";

import type {
  UNSAFE_AssetsManifest as AssetsManifest,
  UNSAFE_RouteModules as RouteModules,
  DataRouter,
  HydrationState,
  RouterInit,
  ClientOnErrorFunction,
} from "react-router";
import {
  UNSAFE_getHydrationData as getHydrationData,
  UNSAFE_invariant as invariant,
  UNSAFE_FrameworkContext as FrameworkContext,
  UNSAFE_decodeViaTurboStream as decodeViaTurboStream,
  UNSAFE_RemixErrorBoundary as RemixErrorBoundary,
  UNSAFE_createBrowserHistory as createBrowserHistory,
  UNSAFE_createClientRoutes as createClientRoutes,
  UNSAFE_createRouter as createRouter,
  UNSAFE_defaultMapRouteProperties as defaultMapRouteProperties,
  UNSAFE_getTurboStreamSingleFetchDataStrategy as getTurboStreamSingleFetchDataStrategy,
  UNSAFE_getPatchRoutesOnNavigationFunction as getPatchRoutesOnNavigationFunction,
  UNSAFE_useFogOFWarDiscovery as useFogOFWarDiscovery,
  UNSAFE_RouteDiscoveryRuntime as RouteDiscoveryRuntime,
  UNSAFE_useCustomRouteDiscovery as useCustomRouteDiscovery,
  UNSAFE_getCustomPatchRoutesOnNavigationFunction as getCustomPatchRoutesOnNavigationFunction,
  UNSAFE_hydrationRouteProperties as hydrationRouteProperties,
  UNSAFE_createClientRoutesWithHMRRevalidationOptOut as createClientRoutesWithHMRRevalidationOptOut,
} from "react-router";
import { CRITICAL_CSS_DATA_ATTRIBUTE } from "../dom/ssr/components";
import { RouterProvider } from "./dom-router-provider";
import type { ClientInstrumentation } from "../router/instrumentation";
import type { HydratedRouterInit } from "../router/router";
import type { RouterFetch } from "../dom/ssr/single-fetch";

type SSRInfo = {
  context: NonNullable<(typeof window)["__reactRouterContext"]>;
  routeModules: RouteModules;
  manifest: AssetsManifest;
  stateDecodingPromise:
    | (Promise<void> & {
        value?: unknown;
        error?: unknown;
      })
    | undefined;
  router: DataRouter | undefined;
  routeDiscoveryRuntime: RouteDiscoveryRuntime | undefined;
  routerInitialized: boolean;
};

let ssrInfo: SSRInfo | null = null;
let router: DataRouter | null = null;
let fetchImplementation: RouterFetch = (request) => window.fetch(request);

function initSsrInfo(): void {
  if (
    !ssrInfo &&
    window.__reactRouterContext &&
    window.__reactRouterManifest &&
    window.__reactRouterRouteModules
  ) {
    if (window.__reactRouterManifest.sri === true) {
      const importMap = document.querySelector("script[rr-importmap]");
      if (importMap?.textContent) {
        try {
          window.__reactRouterManifest.sri = JSON.parse(
            importMap.textContent,
          ).integrity;
        } catch (err) {
          console.error("Failed to parse import map", err);
        }
      }
    }

    ssrInfo = {
      context: window.__reactRouterContext,
      manifest: window.__reactRouterManifest,
      routeModules: window.__reactRouterRouteModules,
      stateDecodingPromise: undefined,
      router: undefined,
      routeDiscoveryRuntime: undefined,
      routerInitialized: false,
    };
  }
}

// A same-document traversal can change the active entry while the entry
// module is loading. Hydrate the document at the URL it was rendered for.
function getHydrationTraversal() {
  let entry = window.navigation?.activation?.entry;
  let current = window.navigation?.currentEntry;
  if (!entry?.url || !current || entry.key === current.key) return;

  let { pathname, search, hash } = new URL(entry.url);
  if (
    !window.history.state?.masked &&
    pathname === window.location.pathname &&
    search === window.location.search
  ) {
    return;
  }

  return {
    location: { pathname, search, hash, key: entry.key, state: null },
    // An entry no longer in the list has index -1.
    delta:
      entry.index >= 0 && current.index >= 0
        ? current.index - entry.index
        : null,
  };
}

function createHydratedRouter({
  getContext,
  instrumentations,
  fetch: fetchImplementation,
}: {
  getContext?: RouterInit["getContext"];
  instrumentations?: ClientInstrumentation[];
  fetch: RouterFetch;
}): DataRouter {
  initSsrInfo();

  if (!ssrInfo) {
    throw new Error(
      "You must be using the SSR features of React Router in order to skip " +
        "passing a `router` prop to `<RouterProvider>`",
    );
  }

  // We need to suspend until the initial state snapshot is decoded into
  // window.__reactRouterContext.state

  let localSsrInfo = ssrInfo;
  let isApiOnly = ssrInfo.context.unstable_apiOnly === true;
  let ssr = ssrInfo.context.ssr;
  // Note: `stateDecodingPromise` is not coupled to `router` - we'll reach this
  // code potentially many times waiting for our state to arrive, but we'll
  // then only get past here and create the `router` one time
  if (!ssrInfo.stateDecodingPromise) {
    let stream = ssrInfo.context.stream;
    invariant(stream, "No stream found for single fetch decoding");
    ssrInfo.context.stream = undefined;
    ssrInfo.stateDecodingPromise = decodeViaTurboStream(stream, window)
      .then((value) => {
        ssrInfo!.context.state =
          value.value as typeof localSsrInfo.context.state;
        localSsrInfo.stateDecodingPromise!.value = true;
      })
      .catch((e) => {
        localSsrInfo.stateDecodingPromise!.error = e;
      });
  }
  if (ssrInfo.stateDecodingPromise.error) {
    throw ssrInfo.stateDecodingPromise.error;
  }
  if (!ssrInfo.stateDecodingPromise.value) {
    throw ssrInfo.stateDecodingPromise;
  }

  let getTraversal =
    ssr && !ssrInfo.context.isSpaMode ? getHydrationTraversal : undefined;
  let hydrationLocation = getTraversal?.()?.location;

  let routes = createClientRoutes(
    ssrInfo.manifest.routes,
    ssrInfo.routeModules,
    ssrInfo.context.state,
    ssr,
    ssrInfo.context.isSpaMode,
    "",
    undefined,
    undefined,
    isApiOnly,
    ssrInfo.manifest,
  );

  let hydrationData: HydrationState | undefined = undefined;
  if (ssrInfo.context.isSpaMode) {
    // In SPA mode we only hydrate build-time root loader data
    let { loaderData } = ssrInfo.context.state;
    if (
      ssrInfo.manifest.routes.root?.hasLoader &&
      loaderData &&
      "root" in loaderData
    ) {
      hydrationData = {
        loaderData: {
          root: loaderData.root,
        },
      };
    }
  } else {
    hydrationData = getHydrationData({
      state: ssrInfo.context.state,
      routes,
      getRouteInfo: (routeId) => ({
        clientLoader: ssrInfo!.routeModules[routeId]?.clientLoader,
        hasLoader: ssrInfo!.manifest.routes[routeId]?.hasLoader === true,
        hasHydrateFallback:
          ssrInfo!.routeModules[routeId]?.HydrateFallback != null,
      }),
      location: hydrationLocation ?? window.location,
      basename: window.__reactRouterContext?.basename,
      future: ssrInfo.context.future,
      isSpaMode: ssrInfo.context.isSpaMode,
    });
  }

  // We cannot support history-state-driven masking with SSR, so if a hard
  // reload is performed we remove the mask and hydrate according to the
  // browser URL. A traversed entry still owns its mask.
  if (!hydrationLocation && window.history.state?.masked) {
    window.history.replaceState(
      { ...window.history.state, masked: undefined },
      "",
    );
  }

  let discoveryRuntime = ssrInfo.context.future.unstable_customRouteDiscovery
    ? new RouteDiscoveryRuntime(ssrInfo, { fetch: fetchImplementation })
    : undefined;

  // We don't use createBrowserRouter here because we need fine-grained control
  // over initialization to support synchronous `clientLoader` flows.
  let routerInit: HydratedRouterInit = {
    routes,
    history: createBrowserHistory(),
    getHydrationTraversal: getTraversal,
    future: {
      unstable_customRouteDiscovery:
        ssrInfo.context.future.unstable_customRouteDiscovery,
    },
    basename: ssrInfo.context.basename,
    getContext,
    hydrationData,
    mapRouteProperties: defaultMapRouteProperties,
    hydrationRouteProperties,
    instrumentations,
    dataStrategy: getTurboStreamSingleFetchDataStrategy(
      () => router,
      ssrInfo.manifest,
      ssrInfo.routeModules,
      ssr,
      fetchImplementation,
      ssrInfo.context.unstable_apiOnly === true,
      ssrInfo.context.unstable_apiServerOrigin,
      ssrInfo.context.isSpaMode,
    ),
    patchRoutesOnNavigation: discoveryRuntime
      ? getCustomPatchRoutesOnNavigationFunction(() => router, discoveryRuntime)
      : getPatchRoutesOnNavigationFunction(
          () => router,
          ssrInfo.manifest,
          ssrInfo.routeModules,
          ssr,
          ssrInfo.context.routeDiscovery,
          ssrInfo.context.isSpaMode,
          ssrInfo.context.basename,
          fetchImplementation,
          ssrInfo.context.unstable_apiServerOrigin,
          isApiOnly,
        ),
  };
  let router = createRouter(routerInit);

  ssrInfo.router = router;
  ssrInfo.routeDiscoveryRuntime = discoveryRuntime;

  // Let the server HTML hydrate before running loaders or catching up
  // with a traversal that happened before the history listener was ready.
  if (router.state.initialized && !hydrationLocation) {
    ssrInfo.routerInitialized = true;
    router.initialize();
  }

  // Build HMR routes with the same settings as the initial routes - the HMR
  // runtime only provides the updated routes and route modules
  let createRoutesForHMR = (
    needsRevalidation: Set<string>,
    manifestRoutes: AssetsManifest["routes"],
    routeModules: RouteModules,
  ) =>
    createClientRoutesWithHMRRevalidationOptOut(
      needsRevalidation,
      manifestRoutes,
      routeModules,
      ssr,
      localSsrInfo.context.isSpaMode,
      isApiOnly,
      localSsrInfo.manifest,
    );

  // @ts-ignore
  router.createRoutesForHMR =
    /* spacer so ts-ignore does not affect the right hand of the assignment */
    createRoutesForHMR;
  window.__reactRouterDataRouter = router;

  return router;
}

/**
 * Props for the {@link dom.HydratedRouter} component.
 *
 * @category Types
 */
export interface HydratedRouterProps {
  /**
   * Context factory function to be passed through to {@link createBrowserRouter}.
   * This function will be called to create a fresh `context` instance on each
   * navigation/fetch and made available to
   * [`clientAction`](../../start/framework/route-module#clientaction)/[`clientLoader`](../../start/framework/route-module#clientloader)
   * functions.
   */
  getContext?: RouterInit["getContext"];
  /**
   * Array of instrumentation objects allowing you to instrument the router and
   * individual routes prior to router initialization (and on any subsequently
   * added routes via `route.lazy` or `patchRoutesOnNavigation`).  This is
   * mostly useful for observability such as wrapping navigations, fetches,
   * as well as route loaders/actions/middlewares with logging and/or performance
   * tracing. See the [docs](../../how-to/instrumentation) for more information.
   *
   * ```tsx
   * const logging = {
   *   router({ instrument }) {
   *     instrument({
   *       navigate: (impl, { to }) => logExecution(`navigate ${to}`, impl),
   *       fetch: (impl, { to }) => logExecution(`fetch ${to}`, impl)
   *     });
   *   },
   *   route({ instrument, id }) {
   *     instrument({
   *       middleware: (impl, { request }) => logExecution(
   *         `middleware ${request.url} (route ${id})`,
   *         impl
   *       ),
   *       loader: (impl, { request }) => logExecution(
   *         `loader ${request.url} (route ${id})`,
   *         impl
   *       ),
   *       action: (impl, { request }) => logExecution(
   *         `action ${request.url} (route ${id})`,
   *         impl
   *       ),
   *     })
   *   }
   * };
   *
   * async function logExecution(label: string, impl: () => Promise<void>) {
   *   let start = performance.now();
   *   console.log(`start ${label}`);
   *   await impl();
   *   let duration = Math.round(performance.now() - start);
   *   console.log(`end ${label} (${duration}ms)`);
   * }
   *
   * startTransition(() => {
   *   hydrateRoot(
   *     document,
   *     <HydratedRouter instrumentations={[logging]} />
   *   );
   * });
   * ```
   */
  instrumentations?: ClientInstrumentation[];
  /**
   * An error handler function that will be called for any middleware, loader, action,
   * or render errors that are encountered in your application.  This is useful for
   * logging or reporting errors instead of in the {@link ErrorBoundary} because it's not
   * subject to re-rendering and will only run one time per error.
   *
   * The `errorInfo` parameter is passed along from
   * [`componentDidCatch`](https://react.dev/reference/react/Component#componentdidcatch)
   * and is only present for render errors.
   *
   * ```tsx
   * <HydratedRouter onError={(error, info) => {
   *   let { location, params, pattern, errorInfo } = info;
   *   console.error(error, location, errorInfo);
   *   reportToErrorService(error, location, errorInfo);
   * }} />
   * ```
   */
  onError?: ClientOnErrorFunction;
  /**
   * Control whether router state updates are internally wrapped in
   * [`React.startTransition`](https://react.dev/reference/react/startTransition).
   *
   * - When left `undefined`, all state updates are wrapped in
   *   `React.startTransition`
   *   - This can lead to buggy behaviors if you are wrapping your own
   *     navigations/fetchers in `startTransition`.
   * - When set to `true`, {@link Link} and {@link Form} navigations will be wrapped
   *   in `React.startTransition` and router state changes will be wrapped in
   *   `React.startTransition` and also sent through
   *   [`useOptimistic`](https://react.dev/reference/react/useOptimistic) to
   *   surface mid-navigation router state changes to the UI.
   * - When set to `false`, the router will not leverage `React.startTransition` or
   *   `React.useOptimistic` on any navigations or state changes.
   *
   * For more information, please see the [docs](../../explanation/react-transitions).
   */
  useTransitions?: boolean;
  /**
   * <docs-warning>This prop is experimental and subject to breaking
   * changes.</docs-warning>
   *
   * Provide a custom implementation for `fetch`, which will be used to perform
   * JavaScript-issued manifest and data requests. The context identifies the
   * operation that initiated each request. Defaults to `window.fetch`.
   *
   * This prop is read when the singleton router is created. Changing it after
   * router initialization has no effect. To use changing values such as auth
   * tokens, read current application state inside the function rather than
   * capturing values from a component render.
   *
   * See the [Custom Fetch guide](../../how-to/custom-fetch) for examples of
   * authentication headers, cross-origin credentials, traversal caching, and
   * retries.
   *
   * <docs-info>
   * Browser-managed data prefetches from {@link Link}, {@link NavLink}, or
   * {@link PrefetchPageLinks} use native `<link rel="prefetch">` elements
   * and do not call this function. If your data requests require custom headers
   * or other request transformations, use `prefetch="none"` on links and avoid
   * rendering {@link PrefetchPageLinks}.
   * </docs-info>
   */
  unstable_fetch?: RouterFetch;
}

/**
 * Framework-mode router component to be used to hydrate a router from a
 * {@link ServerRouter}. See [`entry.client.tsx`](../framework-conventions/entry.client.tsx).
 *
 * @public
 * @category Framework Routers
 * @mode framework
 * @param props Props
 * @param {dom.HydratedRouterProps.getContext} props.getContext n/a
 * @param {dom.HydratedRouterProps.onError} props.onError n/a
 * @param {dom.HydratedRouterProps.unstable_fetch} props.unstable_fetch n/a
 * @returns A React element that represents the hydrated application.
 */
export function HydratedRouter(props: HydratedRouterProps) {
  if (!router) {
    router = createHydratedRouter({
      getContext: props.getContext,
      instrumentations: props.instrumentations,
      fetch: props.unstable_fetch ?? fetchImplementation,
    });
    if (props.unstable_fetch) {
      fetchImplementation = props.unstable_fetch;
    }
  }

  // We only want to show critical CSS in dev for the initial server render to
  // avoid a flash of unstyled content. Once the client-side JS kicks in, we can
  // clear it to avoid duplicate styles.
  let [criticalCss, setCriticalCss] = React.useState(
    process.env.NODE_ENV === "development"
      ? ssrInfo?.context.criticalCss
      : undefined,
  );
  React.useEffect(() => {
    if (process.env.NODE_ENV === "development") {
      // Keep this update from interrupting hydration of pending Suspense
      // boundaries, which would discard their server HTML and client-render
      // them instead.
      React.startTransition(() => {
        setCriticalCss(undefined);
      });
    }
  }, []);
  React.useEffect(() => {
    if (process.env.NODE_ENV === "development" && criticalCss === undefined) {
      // When there's a hydration mismatch, React 19 ignores the server HTML and
      // re-renders from the root, but it doesn't remove any head tags that
      // aren't present in the virtual DOM. This means that the original
      // critical CSS elements are still in the document even though we cleared
      // them in the effect above. To fix this, this effect is designed to clean
      // up any leftover elements. If `criticalCss` is undefined in this effect,
      // this means that React is no longer managing the critical CSS elements,
      // so if there are any left in the document, these are stale elements from
      // the original SSR pass and we can safely remove them.
      document
        .querySelectorAll(`[${CRITICAL_CSS_DATA_ATTRIBUTE}]`)
        .forEach((element) => element.remove());
    }
  }, [criticalCss]);

  let [location, setLocation] = React.useState(router.state.location);

  React.useLayoutEffect(() => {
    // If we had to run clientLoaders on hydration, we delay initialization until
    // after we've hydrated to avoid hydration issues from synchronous client loaders
    if (ssrInfo && ssrInfo.router && !ssrInfo.routerInitialized) {
      ssrInfo.routerInitialized = true;
      ssrInfo.router.initialize();
    }
  }, []);

  React.useLayoutEffect(() => {
    if (ssrInfo && ssrInfo.router) {
      return ssrInfo.router.subscribe((newState) => {
        if (newState.location !== location) {
          setLocation(newState.location);
        }
      });
    }
  }, [location]);

  invariant(ssrInfo, "ssrInfo unavailable for HydratedRouter");
  let ssr = ssrInfo.context.ssr;

  let discoveryRuntime = ssrInfo.routeDiscoveryRuntime;
  let discoveryState: ReturnType<typeof useCustomRouteDiscovery> | undefined;
  // The future flag and runtime are fixed for the lifetime of this router.
  if (discoveryRuntime) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    discoveryState = useCustomRouteDiscovery(discoveryRuntime, props.onError);
  } else {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useFogOFWarDiscovery(
      router,
      ssrInfo.manifest,
      ssrInfo.routeModules,
      ssr,
      ssrInfo.context.routeDiscovery,
      ssrInfo.context.isSpaMode,
      fetchImplementation,
      ssrInfo.context.unstable_apiServerOrigin,
      ssrInfo.context.unstable_apiOnly === true,
    );
  }

  // We need to include a wrapper RemixErrorBoundary here in case the root error
  // boundary also throws and we need to bubble up outside of the router entirely.
  // Then we need a stateful location here so the user can back-button navigate
  // out of there
  return (
    // This fragment is important to ensure we match the <ServerRouter> JSX
    // structure so that useId values hydrate correctly
    <>
      <FrameworkContext.Provider
        value={{
          routeDiscoveryRuntime: discoveryRuntime,
          routeDiscoveryState: discoveryState,
          manifest: ssrInfo.manifest,
          routeModules: ssrInfo.routeModules,
          future: ssrInfo.context.future,
          criticalCss,
          ssr: ssrInfo.context.ssr,
          isSpaMode: ssrInfo.context.isSpaMode,
          unstable_apiOnly: ssrInfo.context.unstable_apiOnly,
          routeDiscovery: ssrInfo.context.routeDiscovery,
          unstable_apiServerOrigin: ssrInfo.context.unstable_apiServerOrigin,
        }}
      >
        <RemixErrorBoundary location={location}>
          <RouterProvider
            router={router}
            useTransitions={props.useTransitions}
            onError={props.onError}
          />
        </RemixErrorBoundary>
      </FrameworkContext.Provider>
      {/*
          This fragment is important to ensure we match the <ServerRouter> JSX
          structure so that useId values hydrate correctly
        */}
      <></>
    </>
  );
}
