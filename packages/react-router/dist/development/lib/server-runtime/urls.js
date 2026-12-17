/**
 * react-router v8.5.5
 *
 * Copyright (c) Remix Software Inc.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE.md file in the root directory of this source tree.
 *
 * @license MIT
 */
import { validateDocumentNavigationTarget, validateNavigationTarget } from "../router/navigation.js";
import { hasInvalidProtocol } from "../router/router.js";
//#region lib/server-runtime/urls.ts
function validateRedirectLocation(location, currentUrl) {
	let url;
	try {
		url = new URL(location, currentUrl);
	} catch {
		throw new Error("Invalid redirect location");
	}
	if (hasInvalidProtocol(url.href)) throw new Error("Invalid redirect location");
	validateDocumentNavigationTarget(location);
	validateNavigationTarget(location, location, currentUrl, "allow-explicit");
}
function toMetaRefreshUrl(location) {
	let start = 0;
	while (location.charCodeAt(start) <= 32) start++;
	let trimmed = location.slice(start);
	return /^["']/.test(trimmed) ? `./${trimmed}` : trimmed;
}
function getNormalizedPath(request, { stripDataSuffix = true } = {}) {
	let url = new URL(request.url);
	let pathname = url.pathname;
	if (stripDataSuffix) if (pathname.endsWith("/_.data")) pathname = pathname.replace(/_\.data$/, "");
	else pathname = pathname.replace(/\.data$/, "");
	let searchParams = new URLSearchParams(url.search);
	searchParams.delete("_routes");
	let search = searchParams.toString();
	if (search) search = `?${search}`;
	return {
		pathname,
		search,
		hash: ""
	};
}
//#endregion
export { getNormalizedPath, toMetaRefreshUrl, validateRedirectLocation };
