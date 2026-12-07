import * as React from "react";

import type {
  ErrorBoundaryProps,
  HydrateFallbackProps,
  RouteComponentProps,
} from "../components";
import {
  useErrorBoundaryProps,
  useHydrateFallbackProps,
  useRouteComponentProps,
} from "../components";

// Client components that `server.rsc.ts` renders around client route exports,
// reading their route props from router context

export function WithComponentProps({
  Component,
}: {
  Component: React.ComponentType<RouteComponentProps>;
}) {
  const props = useRouteComponentProps();
  return React.createElement(Component, props);
}

export function WithHydrateFallbackProps({
  Component,
}: {
  Component: React.ComponentType<HydrateFallbackProps>;
}) {
  const props = useHydrateFallbackProps();
  return React.createElement(Component, props);
}

export function WithErrorBoundaryProps({
  Component,
}: {
  Component: React.ComponentType<ErrorBoundaryProps>;
}) {
  const props = useErrorBoundaryProps();
  return React.createElement(Component, props);
}
