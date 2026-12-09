import * as React from "react";
import type { ClientOnErrorFunction } from "./components";
import type {
  History,
  Location,
  Action as NavigationType,
  To,
} from "./router/history";
import type {
  RelativeRoutingType,
  Router,
  StaticHandlerContext,
} from "./router/router";
import type { TrackedPromise, RouteMatch } from "./router/utils";

export interface DataRouterContextObject
  // Omit `future` since those can be pulled from the `router`
  // `NavigationContext` needs `future`/`useTransitions` since it doesn't
  // have a `router` in all cases
  extends Omit<NavigationContextObject, "future" | "useTransitions"> {
  router: Router;
  staticContext?: StaticHandlerContext;
  onError?: ClientOnErrorFunction;
}

export const DataRouterContext =
  React.createContext<DataRouterContextObject | null>(null);
DataRouterContext.displayName = "DataRouter";

export type DataRouterDataContextObject = Pick<
  Router["state"],
  "loaderData" | "actionData" | "errors"
>;

export type DataRouterNavigationContextObject = Pick<
  Router["state"],
  "navigation" | "revalidation"
>;

export type DataRouterStateContextObject = Omit<
  Router["state"],
  | keyof DataRouterDataContextObject
  | keyof DataRouterNavigationContextObject
  | "fetchers"
>;

export const DataRouterStateContext =
  React.createContext<DataRouterStateContextObject | null>(null);
DataRouterStateContext.displayName = "DataRouterState";

export const DataRouterDataContext =
  React.createContext<DataRouterDataContextObject | null>(null);
DataRouterDataContext.displayName = "DataRouterData";

export const DataRouterNavigationContext =
  React.createContext<DataRouterNavigationContextObject | null>(null);
DataRouterNavigationContext.displayName = "DataRouterNavigation";

export const RSCRouterContext = React.createContext<boolean>(false);
export const RSCErrorAlreadyReportedContext = React.createContext(false);

export function useIsRSCRouterContext(): boolean {
  return React.useContext(RSCRouterContext);
}

export type ViewTransitionContextObject =
  | {
      isTransitioning: false;
    }
  | {
      isTransitioning: true;
      flushSync: boolean;
      currentLocation: Location;
      nextLocation: Location;
    };

export const ViewTransitionContext =
  React.createContext<ViewTransitionContextObject>({
    isTransitioning: false,
  });
ViewTransitionContext.displayName = "ViewTransition";

export type FetchersContextObject = {
  fetchers: Router["state"]["fetchers"];
  // TODO: (v9) Change the useFetcher data from `any` to `unknown`
  fetcherData: Map<string, any>;
};

export const FetchersContext =
  React.createContext<FetchersContextObject | null>(null);
FetchersContext.displayName = "Fetchers";

export const AwaitContext = React.createContext<
  TrackedPromise | PromiseSettledResult<unknown> | null
>(null);
AwaitContext.displayName = "Await";

export const AwaitContextProvider = (
  props: React.ComponentProps<typeof AwaitContext.Provider>,
) => React.createElement(AwaitContext.Provider, props);

export interface NavigateOptions {
  /** Replace the current entry in the history stack instead of pushing a new one */
  replace?: boolean;
  /** Masked URL. An absolute URL is trimmed to its path and must be same-origin */
  mask?: To;
  /** Adds persistent client side routing state to the next location */
  state?: any;
  /** If you are using {@link ScrollRestoration `<ScrollRestoration>`}, prevent the scroll position from being reset to the top of the window when navigating */
  preventScrollReset?: boolean;
  /** Defines the relative path behavior for the link. "route" will use the route hierarchy so ".." will remove all URL segments of the current route pattern while "path" will use the URL path so ".." will remove one URL segment. */
  relative?: RelativeRoutingType;
  /** Wraps the initial state update for this navigation in a {@link https://react.dev/reference/react-dom/flushSync ReactDOM.flushSync} call instead of the default {@link https://react.dev/reference/react/startTransition React.startTransition} */
  flushSync?: boolean;
  /**
   * Enables a view transition for this navigation.
   *
   * @deprecated Use React's `<ViewTransition>` component instead. See the
   * [migration guide](https://reactrouter.com/how-to/view-transitions).
   */
  viewTransition?: boolean;
  /** Specifies the default revalidation behavior after this submission */
  defaultShouldRevalidate?: boolean;
}

/**
 * A Navigator is a "location changer"; it's how you get to different locations.
 *
 * Every history instance conforms to the Navigator interface, but the
 * distinction is useful primarily when it comes to the low-level `<Router>` API
 * where both the location and a navigator must be provided separately in order
 * to avoid "tearing" that may occur in a suspense-enabled app if the action
 * and/or location were to be read directly from the history instance.
 */
export interface Navigator {
  createHref: History["createHref"];
  // Optional for backwards-compat with Router/HistoryRouter usage (edge case)
  createURL?: History["createURL"];
  // Optional for backwards-compat with Router/HistoryRouter usage (edge case)
  encodeLocation?: History["encodeLocation"];
  go: History["go"];
  push(to: To, state?: any, opts?: NavigateOptions): void;
  replace(to: To, state?: any, opts?: NavigateOptions): void;
}

interface NavigationContextObject {
  basename: string;
  navigator: Navigator;
  static: boolean;
  useTransitions: boolean | undefined;
  // TODO: Re-introduce a singular `FutureConfig` once we land our first
  // future.unstable_ or future.v8_ flag
  future: {};
}

export const NavigationContext = React.createContext<NavigationContextObject>(
  null!,
);
NavigationContext.displayName = "Navigation";

interface LocationContextObject {
  location: Location;
  navigationType: NavigationType;
}

export const LocationContext = React.createContext<LocationContextObject>(
  null!,
);
LocationContext.displayName = "Location";

export interface RouteContextObject {
  outlet: React.ReactElement | null;
  matches: RouteMatch[];
  isDataRoute: boolean;
}

export const RouteContext = React.createContext<RouteContextObject>({
  outlet: null,
  matches: [],
  isDataRoute: false,
});
RouteContext.displayName = "Route";

export const IsDataRouteContext = React.createContext(false);
IsDataRouteContext.displayName = "IsDataRoute";

export const RouteIdContext = React.createContext<string | undefined>(
  undefined,
);
RouteIdContext.displayName = "RouteId";

export const RouteErrorContext = React.createContext<any>(null);
RouteErrorContext.displayName = "RouteError";
