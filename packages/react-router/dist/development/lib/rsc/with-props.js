/**
 * react-router v8.5.4
 *
 * Copyright (c) Remix Software Inc.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE.md file in the root directory of this source tree.
 *
 * @license MIT
 */
import { useErrorBoundaryProps, useHydrateFallbackProps, useRouteComponentProps } from "../components.js";
import * as React$1 from "react";
//#region lib/rsc/with-props.tsx
function WithComponentProps({ Component }) {
	const props = useRouteComponentProps();
	return React$1.createElement(Component, props);
}
function WithHydrateFallbackProps({ Component }) {
	const props = useHydrateFallbackProps();
	return React$1.createElement(Component, props);
}
function WithErrorBoundaryProps({ Component }) {
	const props = useErrorBoundaryProps();
	return React$1.createElement(Component, props);
}
//#endregion
export { WithComponentProps, WithErrorBoundaryProps, WithHydrateFallbackProps };
