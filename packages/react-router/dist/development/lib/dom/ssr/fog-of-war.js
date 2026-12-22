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
import { createPath } from "../../router/history.js";
import { joinPaths } from "../../router/utils.js";
import { createClientRoutes } from "./routes.js";
import * as React$1 from "react";
//#region lib/dom/ssr/fog-of-war.ts
const nextPaths = /* @__PURE__ */ new Set();
const discoveredPathsMaxSize = 1e3;
const discoveredPaths = /* @__PURE__ */ new Set();
let allRoutesDiscovered = false;
const URL_LIMIT = 7680;
function getPathsWithAncestors(paths) {
	let result = /* @__PURE__ */ new Set();
	paths.forEach((path) => {
		if (!path.startsWith("/")) path = `/${path}`;
		for (let i = 1; i < path.length; i++) if (path[i] === "/") result.add(path.slice(0, i));
		result.add(path);
	});
	return Array.from(result);
}
function isFogOfWarEnabled(routeDiscovery, ssr) {
	return routeDiscovery.mode === "lazy" && ssr;
}
const MANIFEST_MATCH_COST_LIMIT = 5e4;
const MANIFEST_MATCH_COST_SEGMENT_THRESHOLD = 10;
function shouldUseInitialRouteDiscovery(pathname, matchCost = 0) {
	let segmentCount = pathname.split("/").length - 1;
	return Math.max(segmentCount - 1, 0) * pathname.length + 1 > 7680 || segmentCount > MANIFEST_MATCH_COST_SEGMENT_THRESHOLD && segmentCount * matchCost > 5e4;
}
function getPartialManifest({ sri, ...manifest }, router) {
	let routeIds = new Set(router.state.matches.map((m) => m.route.id));
	let segments = router.state.location.pathname.split("/").filter(Boolean);
	let paths = ["/"];
	segments.pop();
	while (segments.length > 0) {
		paths.push(`/${segments.join("/")}`);
		segments.pop();
	}
	paths.forEach((path) => {
		let matches = router.match(path);
		if (matches) matches.forEach((m) => routeIds.add(m.route.id));
	});
	let initialRoutes = [...routeIds].reduce((acc, id) => Object.assign(acc, { [id]: manifest.routes[id] }), {});
	return {
		...manifest,
		routes: initialRoutes,
		sri: sri ? true : void 0
	};
}
function getPatchRoutesOnNavigationFunction(getRouter, manifest, routeModules, ssr, routeDiscovery, isSpaMode, basename, fetchImplementation = (request) => fetch(request), serverOrigin, isApiOnly = false) {
	if (!isFogOfWarEnabled(routeDiscovery, ssr)) return;
	return async ({ path, patch, signal, fetcherKey }) => {
		if (allRoutesDiscovered || discoveredPaths.has(path)) return;
		let { state } = getRouter();
		let isFetcher = Boolean(fetcherKey);
		await fetchAndApplyManifestPatches([path], isFetcher ? window.location.href : createPath(state.navigation.location || state.location), manifest, routeModules, ssr, isSpaMode, basename, routeDiscovery.manifestPath, patch, signal, fetchImplementation, serverOrigin, isApiOnly, isFetcher);
	};
}
function useFogOFWarDiscovery(router, manifest, routeModules, ssr, routeDiscovery, isSpaMode, fetchImplementation = (request) => fetch(request), serverOrigin, isApiOnly = false) {
	React$1.useEffect(() => {
		if (!isFogOfWarEnabled(routeDiscovery, ssr) || window.navigator?.connection?.saveData === true) return;
		function registerElement(el) {
			let path = el.tagName === "FORM" ? el.getAttribute("action") : el.getAttribute("href");
			if (!path) return;
			let pathname = el.tagName === "A" ? el.pathname : new URL(path, window.location.origin).pathname;
			if (!discoveredPaths.has(pathname)) nextPaths.add(pathname);
		}
		async function fetchPatches() {
			if (allRoutesDiscovered) return;
			document.querySelectorAll("a[data-discover], form[data-discover]").forEach(registerElement);
			let lazyPaths = Array.from(nextPaths.keys()).filter((path) => {
				if (discoveredPaths.has(path)) {
					nextPaths.delete(path);
					return false;
				}
				return true;
			});
			if (lazyPaths.length === 0) return;
			try {
				await fetchAndApplyManifestPatches(lazyPaths, null, manifest, routeModules, ssr, isSpaMode, router.basename, routeDiscovery.manifestPath, router.patchRoutes, void 0, fetchImplementation, serverOrigin, isApiOnly);
			} catch (e) {
				console.error("Failed to fetch manifest patches", e);
			}
		}
		let debouncedFetchPatches = debounce(fetchPatches, 100);
		fetchPatches();
		let observer = new MutationObserver(() => debouncedFetchPatches());
		observer.observe(document.documentElement, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: [
				"data-discover",
				"href",
				"action"
			]
		});
		return () => observer.disconnect();
	}, [
		ssr,
		isSpaMode,
		manifest,
		routeModules,
		router,
		routeDiscovery,
		fetchImplementation,
		serverOrigin,
		isApiOnly
	]);
}
function getManifestPathsParam(paths) {
	return paths.slice().sort().map((path) => path.replace(/,/g, "%2C")).join(",");
}
function getManifestPath(_manifestPath, basename) {
	let manifestPath = _manifestPath || "/__manifest";
	return basename == null ? manifestPath : joinPaths([basename, manifestPath]);
}
const MANIFEST_VERSION_STORAGE_KEY = "react-router-manifest-version";
const MANIFEST_RELOAD_TIMEOUT = 5e3;
let pendingManifestReload;
function reloadManifestDocument(href, preserveCurrentHash) {
	let current = window.location.href;
	let next = new URL(href, current).href;
	if (next.split("#", 1)[0] === current.split("#", 1)[0]) {
		if (preserveCurrentHash) href = next = current;
		if (next.includes("#")) {
			if (next !== current) window.location.href = next;
			window.location.reload();
			return;
		}
	}
	window.location.href = href;
}
async function handleClientVersionMismatch(needsReload, version, errorReloadPath, preserveCurrentHash = false) {
	if (pendingManifestReload) return pendingManifestReload;
	if (!needsReload) {
		try {
			sessionStorage.removeItem(MANIFEST_VERSION_STORAGE_KEY);
		} catch {}
		return false;
	}
	if (!errorReloadPath) {
		console.warn("Detected a manifest version mismatch during eager route discovery. The next navigation/fetch to an undiscovered route will result in a new document navigation to sync up with the latest manifest.");
		return true;
	}
	let alreadyReloaded = false;
	try {
		alreadyReloaded = sessionStorage.getItem(MANIFEST_VERSION_STORAGE_KEY) === version;
		if (!alreadyReloaded) sessionStorage.setItem(MANIFEST_VERSION_STORAGE_KEY, version);
	} catch {}
	if (alreadyReloaded) throw new Error("Unable to discover routes due to manifest version mismatch.");
	let rejectReload;
	let reloadPromise = new Promise((_, reject) => {
		rejectReload = reject;
	});
	pendingManifestReload = reloadPromise;
	let failReload = () => {
		clearTimeout(timeout);
		window.removeEventListener("pageshow", onPageShow);
		pendingManifestReload = void 0;
		rejectReload(/* @__PURE__ */ new Error("Unable to discover routes due to manifest version mismatch."));
	};
	let timeout = setTimeout(failReload, MANIFEST_RELOAD_TIMEOUT);
	let onPageShow = (event) => {
		if (event.persisted) failReload();
	};
	window.addEventListener("pageshow", onPageShow);
	try {
		reloadManifestDocument(errorReloadPath, preserveCurrentHash);
		console.warn("Detected manifest version mismatch, reloading...");
	} catch {
		failReload();
	}
	return reloadPromise;
}
async function fetchAndApplyManifestPatches(paths, errorReloadPath, manifest, routeModules, ssr, isSpaMode, basename, manifestPath, patchRoutes, signal, fetchImplementation = (request) => fetch(request), serverOrigin, isApiOnly = false, preserveCurrentHash = false) {
	paths = getPathsWithAncestors(paths);
	const searchParams = new URLSearchParams();
	searchParams.set("paths", getManifestPathsParam(paths));
	searchParams.set("version", manifest.version);
	let url = new URL(getManifestPath(manifestPath, basename), serverOrigin ?? window.location.origin);
	url.search = searchParams.toString();
	if (url.toString().length > 7680) {
		nextPaths.clear();
		return;
	}
	let serverPatches;
	let allRoutesIncluded = false;
	try {
		let res = await fetchImplementation(new Request(url, { signal }), { type: "manifest" });
		if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
		allRoutesIncluded = res.headers.get("X-React-Router-Route-Discovery") === "initial";
		if (await handleClientVersionMismatch(res.status === 204 && res.headers.has("X-Remix-Reload-Document"), manifest.version, errorReloadPath, preserveCurrentHash)) return;
		serverPatches = await res.json();
	} catch (e) {
		if (signal?.aborted) return;
		throw e;
	}
	if (signal?.aborted) return;
	let knownRoutes = new Set(Object.keys(manifest.routes));
	let patches = Object.values(serverPatches).reduce((acc, route) => {
		if (route && !knownRoutes.has(route.id)) acc[route.id] = route;
		return acc;
	}, {});
	Object.assign(manifest.routes, patches);
	paths.forEach((p) => addToFifoQueue(p, discoveredPaths));
	let parentIds = /* @__PURE__ */ new Set();
	Object.values(patches).forEach((patch) => {
		if (patch && (!patch.parentId || !patches[patch.parentId])) parentIds.add(patch.parentId);
	});
	parentIds.forEach((parentId) => patchRoutes(parentId || null, createClientRoutes(patches, routeModules, null, ssr, isSpaMode, parentId, void 0, void 0, isApiOnly, manifest)));
	if (allRoutesIncluded) allRoutesDiscovered = true;
}
function addToFifoQueue(path, queue) {
	if (queue.size >= discoveredPathsMaxSize) {
		let first = queue.values().next().value;
		if (first !== void 0) queue.delete(first);
	}
	queue.add(path);
}
function debounce(callback, wait) {
	let timeoutId;
	return (...args) => {
		window.clearTimeout(timeoutId);
		timeoutId = window.setTimeout(() => callback(...args), wait);
	};
}
//#endregion
export { MANIFEST_MATCH_COST_LIMIT, URL_LIMIT, getManifestPath, getManifestPathsParam, getPartialManifest, getPatchRoutesOnNavigationFunction, getPathsWithAncestors, handleClientVersionMismatch, isFogOfWarEnabled, shouldUseInitialRouteDiscovery, useFogOFWarDiscovery };
