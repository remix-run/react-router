/**
 * react-router v8.5.3
 *
 * Copyright (c) Remix Software Inc.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE.md file in the root directory of this source tree.
 *
 * @license MIT
 */
import { invariant, parsePath, warning } from "./history.js";
import { compareIndexes, decodePath, explodeOptionalSegments, isAbsoluteChildPath, joinPaths, normalizePathname, stripBasename } from "./utils.js";
import { createMultiMatcher } from "@remix-run/route-pattern/match";
import { compare, descending } from "@remix-run/route-pattern/specificity";
//#region lib/router/matcher-route-pattern.ts
var RoutePatternDataRouteMatcher = class {
	#state;
	#basename;
	constructor(basename) {
		this.#basename = basename;
	}
	update(routes) {
		let branches = flattenRoutes(routes);
		let matcher = createMultiMatcher({ ignoreCase: true });
		let partialPatterns = [];
		branches.forEach((branch, order) => {
			let route = branch.routesMeta[branch.routesMeta.length - 1].route;
			let path = branch.routesMeta.reduce((parentPath, { relativePath }) => /[^/]/.test(relativePath) ? `${parentPath.replace(/\/+$/, "")}/${relativePath.replace(/^\/+/, "")}` : parentPath, "");
			let { pattern, params } = convertReactRouterPathToRoutePattern(path);
			validateRoutePatternSplat(path, pattern);
			let routePattern = addOptionalTrailingSlash(pattern);
			let data = {
				branch,
				order,
				params
			};
			if (!route.children?.some((child) => child.index) || pattern.endsWith("*__rr_splat")) matcher.add(routePattern, data);
			if (!route.index) partialPatterns.push([routePattern === "/" ? `/*__rr_partial` : `${routePattern}(/*__rr_partial)`, data]);
		});
		this.#state = {
			branches,
			matcher,
			partialPatterns
		};
		return branches;
	}
	match(locationArg, allowPartial = false) {
		for (let [, matches] of this.#matchAll(locationArg, allowPartial)) return matches;
		return null;
	}
	*matchDiscoveryCandidates(locationArg) {
		let [best] = this.#matchAll(locationArg, false).next().value ?? [];
		for (let [match, matches] of this.#matchAll(locationArg, true)) {
			let optimistic = {
				...match,
				paramsMeta: {
					...match.paramsMeta,
					pathname: match.paramsMeta.pathname.filter((param) => param.name !== "__rr_partial")
				}
			};
			if (!best || compare(optimistic, best) >= 0) yield matches;
		}
	}
	*#matchAll(locationArg, allowPartial) {
		let pathname = stripBasename((typeof locationArg === "string" ? parsePath(locationArg) : locationArg).pathname || "/", this.#basename);
		if (pathname == null || !pathname.startsWith("/") || unpairedSurrogateRe.test(pathname)) return;
		let decoded = decodePath(pathname);
		let lookupPathname = pathname;
		if (!canDecode(pathname)) lookupPathname = pathname.replace(/%/g, "%25");
		let url = new URL("http://reactrouter.local");
		Object.defineProperty(url, "pathname", { value: lookupPathname.replace(/\/*$/, "/") });
		invariant(this.#state, "Route pattern routes must be initialized before matching.");
		let matches = this.#state.matcher.matchAll(url);
		if (allowPartial) {
			if (!this.#state.partialMatcher) {
				this.#state.partialMatcher = createMultiMatcher({ ignoreCase: true });
				for (let [pattern, data] of this.#state.partialPatterns) this.#state.partialMatcher.add(pattern, data);
			}
			matches.push(...this.#state.partialMatcher.matchAll(url));
		}
		for (let match of prioritizeValidatedMatches(matches)) {
			let routeMatches = convertRoutePatternMatchToRouteMatches(match, decoded, allowPartial);
			if (routeMatches && validateRouteMatchParams(routeMatches)) yield [match, routeMatches];
		}
	}
};
function validateRoutePatternSplat(routePath, routePattern) {
	invariant(getRoutePatternSplatIndexes(routePattern).length <= 1 && isTerminalRoutePatternSplat(routePattern), `Route path "${routePath}" is not supported with \`future.unstable_routePatternMatching\` because React Router only supports a single splat at the end of a route path.`);
}
function getRoutePatternSplatIndexes(routePattern) {
	let splatIndexes = [];
	for (let i = 0; i < routePattern.length; i++) {
		let char = routePattern[i];
		if (char === "\\") {
			i++;
			continue;
		}
		if (char === "*") splatIndexes.push(i);
	}
	return splatIndexes;
}
function isTerminalRoutePatternSplat(routePattern) {
	for (let i = 0; i < routePattern.length; i++) {
		let char = routePattern[i];
		if (char === "\\") {
			i++;
			continue;
		}
		if (char !== "*") continue;
		let suffix = routePattern.slice(i + 1);
		return /^[a-zA-Z_$][a-zA-Z_$0-9]*$/.test(suffix) || suffix === "";
	}
	return true;
}
function addOptionalTrailingSlash(routePattern) {
	return routePattern === "/" ? routePattern : `${routePattern.replace(/\/+$/, "")}(/)`;
}
function flattenRoutes(routes, branches = [], parentsMeta = [], parentPath = "", hasParentOptionalSegments = false) {
	routes.forEach((route, index) => {
		invariant(route.caseSensitive !== true, "`caseSensitive` routes are not supported with `future.unstable_routePatternMatching`.");
		let hasOptionalSegments = route.path?.includes("?") === true;
		let variants = hasOptionalSegments ? explodeOptionalSegments(route.path) : [route.path || ""];
		let discardInvalid = hasParentOptionalSegments || hasOptionalSegments && (!route.path.startsWith("/") || variants.some((path) => isAbsoluteChildPath(path, parentPath)));
		for (let relativePath of variants) {
			if (relativePath.startsWith("/")) {
				let isValid = isAbsoluteChildPath(relativePath, parentPath);
				if (!isValid && discardInvalid) continue;
				invariant(isValid, `Absolute route path "${relativePath}" nested under path "${parentPath}" is not valid. An absolute child route path must start with the combined path of all its parent routes.`);
				relativePath = relativePath.slice(parentPath.length);
			}
			let routesMeta = parentsMeta.concat({
				relativePath,
				caseSensitive: false,
				childrenIndex: index,
				route
			});
			let path = joinPaths([parentPath, relativePath]);
			if (route.children && route.children.length > 0) {
				invariant(route.index !== true, `Index routes must not have child routes. Please remove all child routes from route path "${path}".`);
				flattenRoutes(route.children, branches, routesMeta, path, discardInvalid);
			}
			if (route.path != null || route.index) branches.push({
				path,
				score: 0,
				routesMeta
			});
		}
	});
	return branches;
}
function convertReactRouterPathToRoutePattern(path) {
	warning(path === "*" || !path.endsWith("*") || path.endsWith("/*"), `Route path "${path}" will be treated as if it were "${path.replace(/\*$/, "/*")}" because the \`*\` character must always follow a \`/\` in the pattern. To get rid of this warning, please change the route path to "${path.replace(/\*$/, "/*")}".`);
	if (path.endsWith("*") && path !== "*" && !path.endsWith("/*")) path = path.replace(/\*$/, "/*");
	let params = [];
	return {
		pattern: path.replace(/^\/*/, "/").split("/").map((segment) => {
			if (segment === "*") return "*__rr_splat";
			let paramMatch = segment.match(/^:([\w-]+)(\?)?(.*)$/);
			if (!paramMatch) return escapeRoutePatternLiteral(segment);
			let [, paramName, optional, suffix] = paramMatch;
			let param = `:rr${params.push({
				name: paramName,
				optional: !!optional
			}) - 1}`;
			return `${optional ? `(${param})` : param}${escapeRoutePatternLiteral(suffix)}`;
		}).join("/"),
		params
	};
}
function escapeRoutePatternLiteral(value) {
	return value.replace(/[\\():*$]/g, "\\$&");
}
function validateRouteMatchParams(matches) {
	return matches.every(({ route, params }) => route.unstable_validateParams == null || Object.keys(route.unstable_validateParams).length === 0 || Object.entries(route.unstable_validateParams).every(([param, re]) => params[param] != null ? new RegExp(re.source, re.flags).test(params[param]) : true));
}
function* prioritizeValidatedMatches(matches) {
	matches.sort((a, b) => compareMatches(a, b) || a.data.order - b.data.order);
	let other = 0;
	for (let start = 0; start < matches.length;) {
		if (other <= start) {
			let route = getLeafRoute(matches[start]);
			other = start + 1;
			while (other < matches.length && getLeafRoute(matches[other]) === route) other++;
		}
		if (other === matches.length || compareMatches(matches[other - 1], matches[other]) !== 0) {
			yield* matches.slice(start, other);
			start = other;
			continue;
		}
		let end = start + 1;
		while (end < matches.length && compareMatches(matches[start], matches[end]) === 0) end++;
		yield* orderTies(matches.slice(start, end));
		start = end;
	}
}
function compareMatches(a, b) {
	return descending(a, b) || Number(hasParamValidators(b)) - Number(hasParamValidators(a)) || countMissingOptionalParams(a) - countMissingOptionalParams(b) || Number(isIndexMatch(b)) - Number(isIndexMatch(a)) || Number(b.data.branch.path.endsWith("/")) - Number(a.data.branch.path.endsWith("/"));
}
function* orderTies(ties) {
	let variantsByRoute = /* @__PURE__ */ new Map();
	for (let match of ties) {
		let route = getLeafRoute(match);
		let variants = variantsByRoute.get(route);
		if (variants) variants.push(match);
		else variantsByRoute.set(route, [match]);
	}
	let queues = [...variantsByRoute.values()].map((variants) => ({
		variants,
		next: 0
	}));
	while (queues.length > 0) {
		let heads = queues.map(({ variants, next }) => variants[next].data);
		let index = heads.findIndex((a) => heads.every((b) => b === a || !goesBefore(b, a)));
		if (index === -1) index = heads.indexOf(heads.reduce((a, b) => b.order < a.order ? b : a));
		let queue = queues[index];
		yield queue.variants[queue.next++];
		if (queue.next === queue.variants.length) queues.splice(index, 1);
	}
}
function getLeafRoute(match) {
	let { routesMeta } = match.data.branch;
	return routesMeta[routesMeta.length - 1].route;
}
function goesBefore(a, b) {
	let siblingOrder = compareIndexes(a.branch.routesMeta.map((meta) => meta.childrenIndex), b.branch.routesMeta.map((meta) => meta.childrenIndex));
	return siblingOrder !== 0 ? siblingOrder < 0 : a.order < b.order;
}
function countMissingOptionalParams(match) {
	return match.data.params.filter((param, i) => param.optional && match.params[`rr${i}`] === void 0).length;
}
function isIndexMatch(match) {
	return getLeafRoute(match).index === true;
}
function hasParamValidators(match) {
	return match.data.branch.routesMeta.some((meta) => meta.route.unstable_validateParams != null && Object.keys(meta.route.unstable_validateParams).length > 0);
}
function convertRoutePatternMatchToRouteMatches(match, pathname, allowPartial) {
	let { routesMeta } = match.data.branch;
	let isPartial = Boolean(match.params.__rr_partial);
	let params = {};
	match.data.params.forEach(({ name, optional }, i) => {
		let value = match.params[`rr${i}`];
		if (value !== void 0 || optional) params[name] = value === void 0 ? value : decodeEncodedSlashes(value);
	});
	let matches = [];
	let matchedPathname = "/";
	for (let i = 0; i < routesMeta.length; i++) {
		let meta = routesMeta[i];
		let isLast = i === routesMeta.length - 1;
		let remaining = matchedPathname === "/" ? pathname : pathname.slice(matchedPathname.length) || "/";
		if (/^\/{2,}$/.test(meta.relativePath) && remaining !== "/" && !remaining.startsWith("//")) return null;
		let path = meta.relativePath.replace(/([^/])\*$/, "$1/*").replace(/^\/+|\/+$/g, "");
		let segments = path ? path.split("/") : [];
		let isSplat = segments[segments.length - 1] === "*";
		if (isSplat) segments.pop();
		let prefix = remaining.split("/").slice(0, segments.length + 1).join("/");
		let base = prefix || "/";
		let local = base;
		if (isSplat) {
			let rest = remaining.slice(prefix.length);
			if (!isLast && /[^/]/.test(rest)) {
				if (!allowPartial || routesMeta[routesMeta.length - 1].route.index) return null;
				isPartial = true;
			}
			params["*"] = decodeEncodedSlashes(rest.length > 1 ? rest.slice(1) : "");
			local = remaining;
		} else if (isLast && !isPartial) local = remaining;
		matches.push({
			params,
			pathname: joinPaths([matchedPathname, local]),
			pathnameBase: normalizePathname(joinPaths([matchedPathname, base])),
			route: meta.route
		});
		if (!isLast && base !== "/") {
			let consumed = (matchedPathname === "/" ? "" : matchedPathname) + base;
			matchedPathname = joinPaths([matchedPathname, base]);
			if (matchedPathname !== consumed) return null;
		}
	}
	return matches;
}
const unpairedSurrogateRe = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/;
function canDecode(value) {
	try {
		return typeof decodeURIComponent(value) === "string";
	} catch {
		return false;
	}
}
function decodeEncodedSlashes(value) {
	return value.replace(/%2F/g, "/");
}
//#endregion
export { RoutePatternDataRouteMatcher };
