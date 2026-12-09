import { createMultiMatcher } from "@remix-run/route-pattern/match";
import type { Match, MultiMatcher } from "@remix-run/route-pattern/match";
import { compare, descending } from "@remix-run/route-pattern/specificity";

import type { Location } from "./history";
import type {
  DataRouteObject,
  RouteBranch,
  RouteMatch,
  RouteMeta,
  RouteObject,
} from "./utils";
import {
  compareIndexes as compareSiblingIndexes,
  decodePath,
  explodeOptionalSegments,
  isAbsoluteChildPath,
  joinPaths,
  normalizePathname,
  stripBasename,
} from "./utils";
import { invariant, parsePath, warning } from "./history";
import type { DataRouteMatcher } from "./matcher";

type OrderedBranch<RouteObjectType extends RouteObject = RouteObject> = {
  branch: RouteBranch<RouteObjectType>;
  order: number;
  // Route params by position: patterns name them `rr0`, `rr1`, …
  params: RouteParam[];
};

type RouteParam = {
  name: string;
  // An optional param before a suffix (`:lang?.xml`)
  optional: boolean;
};

type RoutePatternBranchMatcher<
  RouteObjectType extends RouteObject = RouteObject,
> = MultiMatcher<OrderedBranch<RouteObjectType>>;

type RoutePatternMatcherState<
  RouteObjectType extends RouteObject = RouteObject,
> = {
  branches: RouteBranch<RouteObjectType>[];
  matcher: RoutePatternBranchMatcher<RouteObjectType>;
  partialPatterns: [string, OrderedBranch<RouteObjectType>][];
  partialMatcher?: RoutePatternBranchMatcher<RouteObjectType>;
};

export class RoutePatternDataRouteMatcher implements DataRouteMatcher {
  #state: RoutePatternMatcherState<DataRouteObject> | undefined;
  #basename: string;

  constructor(basename: string) {
    this.#basename = basename;
  }

  update(routes: DataRouteObject[]): RouteBranch<DataRouteObject>[] {
    // Each branch is one variant of a route chain with every optional segment
    // either required or removed, in the order the variants are enumerated:
    // earlier optional segments present first, children before parents. That
    // order breaks ties between equally specific matches.
    let branches = flattenRoutes(routes);
    let matcher = createMultiMatcher<OrderedBranch<DataRouteObject>>({
      ignoreCase: true,
    });
    let partialPatterns: [string, OrderedBranch<DataRouteObject>][] = [];

    branches.forEach((branch, order) => {
      let route = branch.routesMeta[branch.routesMeta.length - 1].route;
      // Join the route paths without collapsing empty segments within one
      // (`/a//b`), like the default matcher matches each route's own path. A
      // slash-only path (an absolute child equal to its parent) adds nothing.
      let path = branch.routesMeta.reduce(
        (parentPath, { relativePath }) =>
          /[^/]/.test(relativePath)
            ? `${parentPath.replace(/\/+$/, "")}/${relativePath.replace(/^\/+/, "")}`
            : parentPath,
        "",
      );
      let { pattern, params } = convertReactRouterPathToRoutePattern(path);
      validateRoutePatternSplat(path, pattern);

      let routePattern = addOptionalTrailingSlash(pattern);
      let data = { branch, order, params };

      // A layout with an index child only matches partially, since its index
      // branch matches the same paths (unless the layout ends in a splat)
      if (
        !route.children?.some((child) => child.index) ||
        pattern.endsWith("*__rr_splat")
      ) {
        matcher.add(routePattern, data);
      }

      if (!route.index) {
        partialPatterns.push([
          routePattern === "/"
            ? `/*__rr_partial`
            : `${routePattern}(/*__rr_partial)`,
          data,
        ]);
      }
    });

    this.#state = { branches, matcher, partialPatterns };
    return branches;
  }

  match(
    locationArg: Partial<Location> | string,
    allowPartial = false,
  ): RouteMatch<string, DataRouteObject>[] | null {
    for (let [, matches] of this.#matchAll(locationArg, allowPartial)) {
      return matches;
    }
    return null;
  }

  *matchDiscoveryCandidates(
    locationArg: Partial<Location> | string,
  ): Generator<RouteMatch<string, DataRouteObject>[]> {
    let [best] = this.#matchAll(locationArg, false).next().value ?? [];

    for (let [match, matches] of this.#matchAll(locationArg, true)) {
      // Routes discovered below a partial match can make the rest of the
      // pathname static, so compare it with the best match as if they did
      let optimistic = {
        ...match,
        paramsMeta: {
          ...match.paramsMeta,
          pathname: match.paramsMeta.pathname.filter(
            (param) => param.name !== "__rr_partial",
          ),
        },
      };
      if (!best || compare(optimistic, best) >= 0) {
        yield matches;
      }
    }
  }

  // Every route chain matching the location, best match first
  *#matchAll(
    locationArg: Partial<Location> | string,
    allowPartial: boolean,
  ): Generator<
    [
      Match<string, OrderedBranch<DataRouteObject>>,
      RouteMatch<string, DataRouteObject>[],
    ]
  > {
    let location =
      typeof locationArg === "string" ? parsePath(locationArg) : locationArg;
    let pathname = stripBasename(location.pathname || "/", this.#basename);

    // Like the default matcher, a pathname without a leading slash doesn't
    // match. The trie can't encode unpaired UTF-16 surrogates (`\uD800`).
    if (
      pathname == null ||
      !pathname.startsWith("/") ||
      unpairedSurrogateRe.test(pathname)
    ) {
      return;
    }

    let decoded = decodePath(pathname);
    let lookupPathname = pathname;
    if (!canDecode(pathname)) {
      // The default matcher matches a pathname it can't decode as is (and so
      // does `decodePath`), so have the trie read every `%` literally
      lookupPathname = pathname.replace(/%/g, "%25");
    }
    let url = new URL("http://reactrouter.local");
    // Every route pattern accepts one trailing slash. Look up the pathname with
    // exactly one, so a terminal splat can match an empty segment (/files for
    // files/*) and extra trailing slashes match like the default matcher.
    // Reconstruct matches below using the original pathname and params.
    // Setting `url.pathname` would resolve dot segments (`/a/%2e%2e/b` -> `/b`)
    // and turn `\` into `/`, so the trie reads the pathname as given instead.
    Object.defineProperty(url, "pathname", {
      value: lookupPathname.replace(/\/*$/, "/"),
    });
    invariant(
      this.#state,
      "Route pattern routes must be initialized before matching.",
    );

    let matches = this.#state.matcher.matchAll(url);

    if (allowPartial) {
      // Only route discovery matches partially, so build this matcher lazily
      if (!this.#state.partialMatcher) {
        this.#state.partialMatcher = createMultiMatcher({ ignoreCase: true });
        for (let [pattern, data] of this.#state.partialPatterns) {
          this.#state.partialMatcher.add(pattern, data);
        }
      }
      matches.push(...this.#state.partialMatcher.matchAll(url));
    }

    for (let match of prioritizeValidatedMatches(matches)) {
      let routeMatches = convertRoutePatternMatchToRouteMatches(
        match,
        decoded,
        allowPartial,
      );

      if (routeMatches && validateRouteMatchParams(routeMatches)) {
        yield [match, routeMatches];
      }
    }
  }
}

function validateRoutePatternSplat(
  routePath: string,
  routePattern: string,
): void {
  let splatIndexes = getRoutePatternSplatIndexes(routePattern);

  invariant(
    splatIndexes.length <= 1 && isTerminalRoutePatternSplat(routePattern),
    `Route path "${routePath}" is not supported with ` +
      "`future.unstable_routePatternMatching` because React Router only " +
      "supports a single splat at the end of a route path.",
  );
}

function getRoutePatternSplatIndexes(routePattern: string): number[] {
  let splatIndexes: number[] = [];

  for (let i = 0; i < routePattern.length; i++) {
    let char = routePattern[i];
    if (char === "\\") {
      i++;
      continue;
    }
    if (char === "*") {
      splatIndexes.push(i);
    }
  }

  return splatIndexes;
}

function isTerminalRoutePatternSplat(routePattern: string): boolean {
  for (let i = 0; i < routePattern.length; i++) {
    let char = routePattern[i];
    if (char === "\\") {
      i++;
      continue;
    }

    if (char !== "*") {
      continue;
    }

    let suffix = routePattern.slice(i + 1);
    return /^[a-zA-Z_$][a-zA-Z_$0-9]*$/.test(suffix) || suffix === "";
  }

  return true;
}

function addOptionalTrailingSlash(routePattern: string): string {
  return routePattern === "/"
    ? routePattern
    : `${routePattern.replace(/\/+$/, "")}(/)`;
}

function flattenRoutes<RouteObjectType extends RouteObject = RouteObject>(
  routes: RouteObjectType[],
  branches: RouteBranch<RouteObjectType>[] = [],
  parentsMeta: RouteMeta<RouteObjectType>[] = [],
  parentPath = "",
  hasParentOptionalSegments = false,
): RouteBranch<RouteObjectType>[] {
  routes.forEach((route, index) => {
    invariant(
      route.caseSensitive !== true,
      "`caseSensitive` routes are not supported with " +
        "`future.unstable_routePatternMatching`.",
    );

    let hasOptionalSegments = route.path?.includes("?") === true;
    let variants = hasOptionalSegments
      ? explodeOptionalSegments(route.path!)
      : [route.path || ""];
    // An absolute variant that doesn't extend the parent path is dropped when
    // another variant (or the parent's) can still match, and throws otherwise.
    // Like the default matcher, children inherit this.
    let discardInvalid =
      hasParentOptionalSegments ||
      (hasOptionalSegments &&
        (!route.path!.startsWith("/") ||
          variants.some((path) => isAbsoluteChildPath(path, parentPath))));

    for (let relativePath of variants) {
      if (relativePath.startsWith("/")) {
        let isValid = isAbsoluteChildPath(relativePath, parentPath);
        if (!isValid && discardInvalid) {
          continue;
        }
        invariant(
          isValid,
          `Absolute route path "${relativePath}" nested under path ` +
            `"${parentPath}" is not valid. An absolute child route path ` +
            `must start with the combined path of all its parent routes.`,
        );
        relativePath = relativePath.slice(parentPath.length);
      }

      let routesMeta = parentsMeta.concat({
        relativePath,
        caseSensitive: false,
        childrenIndex: index,
        route,
      });
      let path = joinPaths([parentPath, relativePath]);

      if (route.children && route.children.length > 0) {
        invariant(
          // Our types know better, but runtime JS may not!
          // @ts-expect-error
          route.index !== true,
          `Index routes must not have child routes. Please remove ` +
            `all child routes from route path "${path}".`,
        );

        flattenRoutes(
          route.children,
          branches,
          routesMeta,
          path,
          discardInvalid,
        );
      }

      if (route.path != null || route.index) {
        branches.push({ path, score: 0, routesMeta });
      }
    }
  });

  return branches;
}

function convertReactRouterPathToRoutePattern(path: string): {
  pattern: string;
  params: RouteParam[];
} {
  warning(
    path === "*" || !path.endsWith("*") || path.endsWith("/*"),
    `Route path "${path}" will be treated as if it were ` +
      `"${path.replace(/\*$/, "/*")}" because the \`*\` character must ` +
      `always follow a \`/\` in the pattern. To get rid of this warning, ` +
      `please change the route path to "${path.replace(/\*$/, "/*")}".`,
  );

  if (path.endsWith("*") && path !== "*" && !path.endsWith("/*")) {
    path = path.replace(/\*$/, "/*");
  }

  // React Router param names can contain characters route-pattern names can't
  // (`:user-id`), so patterns use positional names
  let params: RouteParam[] = [];
  let pattern = path
    .replace(/^\/*/, "/")
    .split("/")
    .map((segment) => {
      if (segment === "*") {
        return "*__rr_splat";
      }

      let paramMatch = segment.match(/^:([\w-]+)(\?)?(.*)$/);
      if (!paramMatch) {
        return escapeRoutePatternLiteral(segment);
      }

      let [, paramName, optional, suffix] = paramMatch;
      let param = `:rr${params.push({ name: paramName, optional: !!optional }) - 1}`;
      // A whole optional segment is expanded into variants, but an optional
      // param before a suffix (`:lang?.xml`) stays optional within the segment
      return `${optional ? `(${param})` : param}${escapeRoutePatternLiteral(suffix)}`;
    })
    .join("/");

  return { pattern, params };
}

function escapeRoutePatternLiteral(value: string): string {
  // `$` would continue a param name (`:id$`)
  return value.replace(/[\\():*$]/g, "\\$&");
}

function validateRouteMatchParams<
  RouteObjectType extends RouteObject = RouteObject,
>(matches: RouteMatch<string, RouteObjectType>[]): boolean {
  return matches.every(
    ({ route, params }) =>
      route.unstable_validateParams == null ||
      Object.keys(route.unstable_validateParams).length === 0 ||
      Object.entries(route.unstable_validateParams).every(([param, re]) =>
        params[param] != null
          ? new RegExp(re.source, re.flags).test(params[param])
          : true,
      ),
  );
}

// Yields matches best first, ordering equally specific matches of different
// routes only as far as they're read
function* prioritizeValidatedMatches<
  RouteObjectType extends RouteObject = RouteObject,
>(
  matches: Match<string, OrderedBranch<RouteObjectType>>[],
): Generator<Match<string, OrderedBranch<RouteObjectType>>> {
  matches.sort((a, b) => compareMatches(a, b) || a.data.order - b.data.order);

  // The end of the variants of one route from `start`
  let other = 0;
  for (let start = 0; start < matches.length; ) {
    if (other <= start) {
      let route = getLeafRoute(matches[start]);
      other = start + 1;
      while (other < matches.length && getLeafRoute(matches[other]) === route) {
        other++;
      }
    }
    // Variants of one route are already in order, unless the last of them
    // ties with another route's match
    if (
      other === matches.length ||
      compareMatches(matches[other - 1], matches[other]) !== 0
    ) {
      yield* matches.slice(start, other);
      start = other;
      continue;
    }
    let end = start + 1;
    while (
      end < matches.length &&
      compareMatches(matches[start], matches[end]) === 0
    ) {
      end++;
    }
    yield* orderTies(matches.slice(start, end));
    start = end;
  }
}

function compareMatches<RouteObjectType extends RouteObject = RouteObject>(
  a: Match<string, OrderedBranch<RouteObjectType>>,
  b: Match<string, OrderedBranch<RouteObjectType>>,
): number {
  return (
    descending(a, b) ||
    Number(hasParamValidators(b)) - Number(hasParamValidators(a)) ||
    // A literal `.xml` ranks above `:lang?.xml` without its param
    countMissingOptionalParams(a) - countMissingOptionalParams(b) ||
    Number(isIndexMatch(b)) - Number(isIndexMatch(a)) ||
    // Like the default matcher, a route that ends at its parent's path
    // (`path: ""`) or with a slash ranks above the same path without one
    Number(b.data.branch.path.endsWith("/")) -
      Number(a.data.branch.path.endsWith("/"))
  );
}

// Order a run of equally specific matches (sorted in variant order) as a set:
// pairwise, the default matcher prefers the earlier of two sibling routes and
// otherwise the earlier variant (earlier optional segments present first,
// children before parents), and those rules can disagree in a cycle. So
// repeatedly take the first match that no other remaining match goes before,
// or the first one if they all do.
//
// Variants of one route always go in variant order, and when a later variant
// of a route goes before another match, so does its first remaining one. So
// only the first remaining variant of each route needs comparing, and at most
// one of those goes first.
function* orderTies<RouteObjectType extends RouteObject = RouteObject>(
  ties: Match<string, OrderedBranch<RouteObjectType>>[],
): Generator<Match<string, OrderedBranch<RouteObjectType>>> {
  let variantsByRoute = new Map<
    RouteObjectType,
    Match<string, OrderedBranch<RouteObjectType>>[]
  >();
  for (let match of ties) {
    let route = getLeafRoute(match);
    let variants = variantsByRoute.get(route);
    if (variants) {
      variants.push(match);
    } else {
      variantsByRoute.set(route, [match]);
    }
  }

  let queues = [...variantsByRoute.values()].map((variants) => ({
    variants,
    next: 0,
  }));
  while (queues.length > 0) {
    let heads = queues.map(({ variants, next }) => variants[next].data);
    let index = heads.findIndex((a) =>
      heads.every((b) => b === a || !goesBefore(b, a)),
    );
    if (index === -1) {
      index = heads.indexOf(
        heads.reduce((a, b) => (b.order < a.order ? b : a)),
      );
    }
    let queue = queues[index];
    yield queue.variants[queue.next++];
    if (queue.next === queue.variants.length) {
      queues.splice(index, 1);
    }
  }
}

function getLeafRoute<RouteObjectType extends RouteObject = RouteObject>(
  match: Match<string, OrderedBranch<RouteObjectType>>,
): RouteObjectType {
  let { routesMeta } = match.data.branch;
  return routesMeta[routesMeta.length - 1].route;
}

function goesBefore(a: OrderedBranch, b: OrderedBranch): boolean {
  let aIndexes = a.branch.routesMeta.map((meta) => meta.childrenIndex);
  let bIndexes = b.branch.routesMeta.map((meta) => meta.childrenIndex);
  let siblingOrder = compareSiblingIndexes(aIndexes, bIndexes);
  return siblingOrder !== 0 ? siblingOrder < 0 : a.order < b.order;
}

function countMissingOptionalParams<
  RouteObjectType extends RouteObject = RouteObject,
>(match: Match<string, OrderedBranch<RouteObjectType>>): number {
  return match.data.params.filter(
    (param, i) => param.optional && match.params[`rr${i}`] === undefined,
  ).length;
}

function isIndexMatch<RouteObjectType extends RouteObject = RouteObject>(
  match: Match<string, OrderedBranch<RouteObjectType>>,
): boolean {
  return getLeafRoute(match).index === true;
}

function hasParamValidators<RouteObjectType extends RouteObject = RouteObject>(
  match: Match<string, OrderedBranch<RouteObjectType>>,
): boolean {
  return match.data.branch.routesMeta.some(
    (meta) =>
      meta.route.unstable_validateParams != null &&
      Object.keys(meta.route.unstable_validateParams).length > 0,
  );
}

// Split a route-pattern match across the routes of its branch. Every segment
// of a branch is required, so each route consumes a known number of pathname
// segments; a splat takes the rest. A partial match stops after the last
// route's own segments.
function convertRoutePatternMatchToRouteMatches<
  RouteObjectType extends RouteObject = RouteObject,
>(
  match: Match<string, OrderedBranch<RouteObjectType>>,
  pathname: string,
  allowPartial: boolean,
): RouteMatch<string, RouteObjectType>[] | null {
  let { routesMeta } = match.data.branch;
  let isPartial = Boolean(match.params.__rr_partial);
  let params: Record<string, string | undefined> = {};
  match.data.params.forEach(({ name, optional }, i) => {
    let value = match.params[`rr${i}`];
    // Like the default matcher, a missing `:lang?.xml` param is still a key
    if (value !== undefined || optional) {
      params[name] = value === undefined ? value : decodeEncodedSlashes(value);
    }
  });

  let matches: RouteMatch<string, RouteObjectType>[] = [];
  let matchedPathname = "/";
  for (let i = 0; i < routesMeta.length; i++) {
    let meta = routesMeta[i];
    let isLast = i === routesMeta.length - 1;
    let remaining =
      matchedPathname === "/"
        ? pathname
        : pathname.slice(matchedPathname.length) || "/";
    // The default matcher's `//` path doesn't consume its empty segment, so it
    // only matches where the pathname ends or has one
    if (
      /^\/{2,}$/.test(meta.relativePath) &&
      remaining !== "/" &&
      !remaining.startsWith("//")
    ) {
      return null;
    }
    // `files*` is the legacy form of `files/*`
    let path = meta.relativePath
      .replace(/([^/])\*$/, "$1/*")
      .replace(/^\/+|\/+$/g, "");
    let segments = path ? path.split("/") : [];
    let isSplat = segments[segments.length - 1] === "*";
    if (isSplat) segments.pop();
    let prefix = remaining
      .split("/")
      .slice(0, segments.length + 1)
      .join("/");
    let base = prefix || "/";
    let local = base;

    if (isSplat) {
      let rest = remaining.slice(prefix.length);
      // Routes below a splat have no path, so they only match when nothing
      // but slashes is left, or partially (but an index never does)
      if (!isLast && /[^/]/.test(rest)) {
        if (!allowPartial || routesMeta[routesMeta.length - 1].route.index) {
          return null;
        }
        isPartial = true;
      }
      params["*"] = decodeEncodedSlashes(rest.length > 1 ? rest.slice(1) : "");
      local = remaining;
    } else if (isLast && !isPartial) {
      local = remaining;
    }

    matches.push({
      params,
      pathname: joinPaths([matchedPathname, local]),
      pathnameBase: normalizePathname(joinPaths([matchedPathname, base])),
      route: meta.route,
    });

    if (!isLast && base !== "/") {
      let consumed = (matchedPathname === "/" ? "" : matchedPathname) + base;
      matchedPathname = joinPaths([matchedPathname, base]);
      // `joinPaths` collapses `//`, `/\\` and `\\/`, so a child can't continue
      // from where this route's matched path ends (the default matcher
      // doesn't match either)
      if (matchedPathname !== consumed) {
        return null;
      }
    }
  }

  return matches;
}

// Unpaired UTF-16 surrogates, which `encodeURIComponent` throws on
const unpairedSurrogateRe =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function canDecode(value: string): boolean {
  try {
    return typeof decodeURIComponent(value) === "string";
  } catch {
    return false;
  }
}

// `decodePath` keeps encoded slashes as `%2F` so they don't split segments;
// param values get them back as `/`, like the default matcher's
function decodeEncodedSlashes(value: string): string {
  return value.replace(/%2F/g, "/");
}
