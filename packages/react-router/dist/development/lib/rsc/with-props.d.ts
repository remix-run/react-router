
import { Params, UIMatch } from "../router/utils.js";
import { ErrorBoundaryProps, HydrateFallbackProps, RouteComponentProps } from "../components.js";
import * as React$1 from "react";

//#region lib/rsc/with-props.d.ts
declare function WithComponentProps({
  Component
}: {
  Component: React$1.ComponentType<RouteComponentProps>;
}): React$1.ReactElement<{
  params: Readonly<Params<string>>;
  loaderData: any;
  actionData: any;
  matches: UIMatch<unknown, unknown>[];
}, string | React$1.JSXElementConstructor<any>>;
declare function WithHydrateFallbackProps({
  Component
}: {
  Component: React$1.ComponentType<HydrateFallbackProps>;
}): React$1.ReactElement<{
  params: Readonly<Params<string>>;
  loaderData: any;
  actionData: any;
}, string | React$1.JSXElementConstructor<any>>;
declare function WithErrorBoundaryProps({
  Component
}: {
  Component: React$1.ComponentType<ErrorBoundaryProps>;
}): React$1.ReactElement<{
  params: Readonly<Params<string>>;
  loaderData: any;
  actionData: any;
  error: unknown;
}, string | React$1.JSXElementConstructor<any>>;
//#endregion
export { WithComponentProps, WithErrorBoundaryProps, WithHydrateFallbackProps };