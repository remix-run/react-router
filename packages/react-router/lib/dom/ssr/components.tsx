import type {
  FocusEventHandler,
  MouseEventHandler,
  TouchEventHandler,
} from "react";
import * as React from "react";

import type { RouterState } from "../../router/router";
import type { DataRouteMatch } from "../../router/utils";

import type { FrameworkContextObject } from "./entry";
import invariant from "./invariant";
import {
  getKeyedLinksForMatches,
  getKeyedPrefetchLinks,
  getModuleLinkHrefs,
  getNewMatchesForLinks,
  isPageLinkDescriptor,
} from "./links";
import type { KeyedHtmlLinkDescriptor } from "./links";
import { escapeHtml } from "./markup";
import type {
  MetaFunction,
  MetaDescriptor,
  MetaMatch,
  MetaMatches,
} from "./routeModules";
import { singleFetchUrl } from "./single-fetch";
import { useIsRSCRouterContext } from "../../context";
import { warnOnce } from "../../server-runtime/warnings";
import {
  useDataRouterContext,
  useDataRouterData,
  useDataRouterState,
  useLocation,
} from "../../hooks";
import { getPartialManifest, isFogOfWarEnabled } from "./fog-of-war";
import type { PageLinkDescriptor } from "../../router/links";

////////////////////////////////////////////////////////////////////////////////
// FrameworkContext

export const FrameworkContext = React.createContext<
  FrameworkContextObject | undefined
>(undefined);
FrameworkContext.displayName = "FrameworkContext";

export function useFrameworkContext(): FrameworkContextObject {
  let context = React.useContext(FrameworkContext);
  invariant(
    context,
    "You must render this element inside a <HydratedRouter> element",
  );
  return context;
}

////////////////////////////////////////////////////////////////////////////////
// Public API

/**
 * Defines the [lazy route discovery](../../explanation/lazy-route-discovery)
 * behavior of the link/form:
 *
 * - "render" - default, discover the route when the link renders
 * - "none" - don't eagerly discover, only discover if the link is clicked
 */
export type DiscoverBehavior = "render" | "none";

/**
 * Defines the prefetching behavior of the link:
 *
 * - "none": Never fetched
 * - "intent": Fetched when the user focuses or hovers the link
 * - "render": Fetched when the link is rendered
 * - "viewport": Fetched when the link is in the viewport
 */
export type PrefetchBehavior = "intent" | "render" | "none" | "viewport";

interface PrefetchHandlers {
  onFocus?: FocusEventHandler;
  onBlur?: FocusEventHandler;
  onMouseEnter?: MouseEventHandler;
  onMouseLeave?: MouseEventHandler;
  onTouchStart?: TouchEventHandler;
}

export function usePrefetchBehavior<T extends HTMLAnchorElement>(
  prefetch: PrefetchBehavior,
  theirElementProps: PrefetchHandlers,
): [boolean, React.RefObject<T | null>, PrefetchHandlers] {
  let frameworkContext = React.useContext(FrameworkContext);
  let [maybePrefetch, setMaybePrefetch] = React.useState(false);
  let [shouldPrefetch, setShouldPrefetch] = React.useState(false);
  let { onFocus, onBlur, onMouseEnter, onMouseLeave, onTouchStart } =
    theirElementProps;

  let ref = React.useRef<T>(null);

  React.useEffect(() => {
    if (prefetch === "render") {
      setShouldPrefetch(true);
    }

    if (prefetch === "viewport") {
      let callback: IntersectionObserverCallback = (entries) => {
        entries.forEach((entry) => {
          setShouldPrefetch(entry.isIntersecting);
        });
      };
      let observer = new IntersectionObserver(callback, { threshold: 0.5 });
      if (ref.current) observer.observe(ref.current);

      return () => {
        observer.disconnect();
      };
    }
  }, [prefetch]);

  React.useEffect(() => {
    if (maybePrefetch) {
      let id = setTimeout(() => {
        setShouldPrefetch(true);
      }, 100);
      return () => {
        clearTimeout(id);
      };
    }
  }, [maybePrefetch]);

  let setIntent = () => {
    setMaybePrefetch(true);
  };

  let cancelIntent = () => {
    setMaybePrefetch(false);
    setShouldPrefetch(false);
  };

  // No prefetching if not using SSR
  if (!frameworkContext) {
    return [false, ref, {}];
  }

  if (prefetch !== "intent") {
    return [shouldPrefetch, ref, {}];
  }

  // When using prefetch="intent" we need to attach focus/hover listeners
  return [
    shouldPrefetch,
    ref,
    {
      onFocus: composeEventHandlers(onFocus, setIntent),
      onBlur: composeEventHandlers(onBlur, cancelIntent),
      onMouseEnter: composeEventHandlers(onMouseEnter, setIntent),
      onMouseLeave: composeEventHandlers(onMouseLeave, cancelIntent),
      onTouchStart: composeEventHandlers(onTouchStart, setIntent),
    },
  ];
}

export function composeEventHandlers<
  EventType extends React.SyntheticEvent | Event,
>(
  theirHandler: ((event: EventType) => any) | undefined,
  ourHandler: (event: EventType) => any,
): (event: EventType) => any {
  return (event) => {
    theirHandler && theirHandler(event);
    if (!event.defaultPrevented) {
      ourHandler(event);
    }
  };
}

// Return the matches actively being displayed:
// - In SPA Mode we only SSR/hydrate the root match, and include all matches
//   after hydration. This lets the router handle initial match loads via lazy().
// - When an error boundary is rendered, we slice off matches up to the
//   boundary for <Links>/<Meta>
function getActiveMatches(
  matches: RouterState["matches"],
  errors: RouterState["errors"],
  isSpaMode: boolean,
) {
  if (isSpaMode && !isHydrated) {
    return [matches[0]];
  }

  if (errors) {
    let errorIdx = matches.findIndex((m) => errors[m.route.id] !== undefined);
    return matches.slice(0, errorIdx + 1);
  }

  return matches;
}

export const CRITICAL_CSS_DATA_ATTRIBUTE = "data-react-router-critical-css";

/**
 * Props for the {@link Links} component.
 *
 * @category Types
 */
export interface LinksProps {
  /**
   * A [`nonce`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/nonce)
   * attribute to render on the [`<link>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/link)
   * element. If not provided in Framework Mode, it will default to any
   * {@link ServerRouter | `<ServerRouter nonce>`} prop.
   */
  nonce?: string | undefined;
  /**
   * A [`crossOrigin`](https://developer.mozilla.org/en-US/docs/Web/HTML/Attributes/crossorigin)
   * attribute to render on the [`<link>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/link)
   * element. This is also applied to the stylesheet preload links React
   * Router adds during client-side navigations, and to the prefetch links
   * that [`<Link prefetch>`](./Link#prefetch) and
   * [`<PrefetchPageLinks>`](./PrefetchPageLinks) render for a route's
   * [`links`](../../start/framework/route-module#links), unless a link
   * descriptor or `<PrefetchPageLinks crossOrigin>` specifies its own.
   */
  crossOrigin?: "anonymous" | "use-credentials";
}

/**
 * Renders all the [`<link>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/link)
 * tags created by the route module's [`links`](../../start/framework/route-module#links)
 * export. You should render it inside the [`<head>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/head)
 * of your document.
 *
 * @example
 * import { Links } from "react-router";
 *
 * export default function Root() {
 *   return (
 *     <html>
 *       <head>
 *         <Links />
 *       </head>
 *       <body></body>
 *     </html>
 *   );
 * }
 *
 * @public
 * @category Components
 * @mode framework
 * @param props Props
 * @param {LinksProps.nonce} props.nonce n/a
 * @param {LinksProps.crossOrigin} props.crossOrigin n/a
 * @returns A collection of React elements for [`<link>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/link)
 * tags
 */
export function Links({ nonce, crossOrigin }: LinksProps): React.JSX.Element {
  let {
    isSpaMode,
    manifest,
    routeModules,
    criticalCss,
    nonce: contextNonce,
  } = useFrameworkContext();
  let { matches: routerMatches } = useDataRouterState("Links");
  let { errors } = useDataRouterData("Links");

  let matches = getActiveMatches(routerMatches, errors, isSpaMode);

  let keyedLinks = React.useMemo(
    () => getKeyedLinksForMatches(matches, routeModules, manifest),
    [matches, routeModules, manifest],
  );

  if (nonce == null && contextNonce) {
    nonce = contextNonce;
  }
  // Record the CORS mode on the client manifest so stylesheet preloads and
  // prefetches created outside of this component use the same mode as the
  // stylesheets rendered here - otherwise the browser can't reuse them. This
  // is a layout effect so it only reflects committed renders, and so it runs
  // before `<HydratedRouter>` initializes the router in its own layout effect.
  React.useLayoutEffect(() => {
    manifest.crossOrigin = crossOrigin;
  }, [manifest, crossOrigin]);

  return (
    <>
      {typeof criticalCss === "string" ? (
        <style
          {...{ [CRITICAL_CSS_DATA_ATTRIBUTE]: "" }}
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: criticalCss }}
        />
      ) : null}
      {typeof criticalCss === "object" ? (
        <link
          {...{ [CRITICAL_CSS_DATA_ATTRIBUTE]: "" }}
          rel="stylesheet"
          href={criticalCss.href}
          nonce={nonce}
          suppressHydrationWarning
          crossOrigin={crossOrigin}
        />
      ) : null}
      {keyedLinks.map(({ key, link }) =>
        isPageLinkDescriptor(link) ? (
          <PrefetchPageLinks
            key={key}
            nonce={nonce}
            {...link}
            crossOrigin={link.crossOrigin ?? crossOrigin}
          />
        ) : (
          <link
            key={key}
            nonce={nonce}
            suppressHydrationWarning
            {...link}
            crossOrigin={link.crossOrigin ?? crossOrigin}
          />
        ),
      )}
    </>
  );
}

/**
 * Renders [`<link rel=prefetch|modulepreload>`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLLinkElement/rel)
 * tags for modules and data of another page to enable an instant navigation to
 * that page. [`<Link prefetch>`](./Link#prefetch) uses this internally, but you
 * can render it to prefetch a page for any other reason.
 *
 * For example, you may render one of this as the user types into a search field
 * to prefetch search results before they click through to their selection.
 *
 * @example
 * import { PrefetchPageLinks } from "react-router";
 *
 * <PrefetchPageLinks page="/absolute/path" />
 *
 * @public
 * @category Components
 * @mode framework
 * @param props Props
 * @param {PageLinkDescriptor.page} props.page n/a
 * @param props.linkProps Additional props to spread onto the [`<link>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/link)
 * tags, such as [`crossOrigin`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLLinkElement/crossOrigin),
 * [`integrity`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLLinkElement/integrity),
 * [`rel`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLLinkElement/rel),
 * etc.
 * @returns A collection of React elements for [`<link>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/link)
 * tags
 */
export function PrefetchPageLinks({ page, ...linkProps }: PageLinkDescriptor) {
  let rsc = useIsRSCRouterContext();
  let { nonce: contextNonce } = useFrameworkContext();
  let { router } = useDataRouterContext("PrefetchPageLinks");
  let matches = React.useMemo(
    () => router.match(page),
    // Include router.routes to re-match if new routes arrive
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [router, router.routes, page],
  );

  if (!matches) {
    return null;
  }

  if (linkProps.nonce == null && contextNonce) {
    linkProps = { ...linkProps, nonce: contextNonce };
  }

  if (rsc) {
    return (
      <RSCPrefetchPageLinksImpl page={page} matches={matches} {...linkProps} />
    );
  }

  return <PrefetchPageLinksImpl page={page} matches={matches} {...linkProps} />;
}

function useKeyedPrefetchLinks(matches: DataRouteMatch[]) {
  let { manifest, routeModules } = useFrameworkContext();

  let [keyedPrefetchLinks, setKeyedPrefetchLinks] = React.useState<
    KeyedHtmlLinkDescriptor[]
  >([]);

  React.useEffect(() => {
    let interrupted: boolean = false;

    void getKeyedPrefetchLinks(matches, manifest, routeModules).then(
      (links) => {
        if (!interrupted) {
          setKeyedPrefetchLinks(links);
        }
      },
    );

    return () => {
      interrupted = true;
    };
  }, [matches, manifest, routeModules]);

  return keyedPrefetchLinks;
}

function RSCPrefetchPageLinksImpl({
  page,
  matches: nextMatches,
  ...linkProps
}: PageLinkDescriptor & {
  matches: DataRouteMatch[];
}) {
  let location = useLocation();
  let { unstable_apiServerOrigin } = useFrameworkContext();

  let dataHrefs = React.useMemo(() => {
    if (page === location.pathname + location.search + location.hash) {
      // Because we opt-into revalidation, don't compute this for the current page
      // since it would always trigger a prefetch of the existing loaders
      return [];
    }
    let url = singleFetchUrl(page, "rsc", unstable_apiServerOrigin);

    let hasSomeRoutesWithShouldRevalidate = false;
    let targetRoutes: string[] = [];
    for (let match of nextMatches) {
      if (typeof match.route.shouldRevalidate === "function") {
        hasSomeRoutesWithShouldRevalidate = true;
      } else {
        targetRoutes.push(match.route.id);
      }
    }

    if (hasSomeRoutesWithShouldRevalidate && targetRoutes.length > 0) {
      url.searchParams.set("_routes", targetRoutes.join(","));
    }

    return [
      unstable_apiServerOrigin ? url.toString() : url.pathname + url.search,
    ];
  }, [page, location, nextMatches, unstable_apiServerOrigin]);

  return (
    <>
      {dataHrefs.map((href) => (
        <link key={href} rel="prefetch" as="fetch" href={href} {...linkProps} />
      ))}
    </>
  );
}

function PrefetchPageLinksImpl({
  page,
  matches: nextMatches,
  ...linkProps
}: PageLinkDescriptor & {
  matches: DataRouteMatch[];
}) {
  let location = useLocation();
  let { manifest, routeModules, unstable_apiServerOrigin } =
    useFrameworkContext();
  let { matches } = useDataRouterState("PrefetchPageLinks");
  let { loaderData } = useDataRouterData("PrefetchPageLinks");

  let newMatchesForData = React.useMemo(
    () =>
      getNewMatchesForLinks(
        page,
        nextMatches,
        matches,
        manifest,
        location,
        "data",
      ),
    [page, nextMatches, matches, manifest, location],
  );

  let newMatchesForAssets = React.useMemo(
    () =>
      getNewMatchesForLinks(
        page,
        nextMatches,
        matches,
        manifest,
        location,
        "assets",
      ),
    [page, nextMatches, matches, manifest, location],
  );

  let dataHrefs = React.useMemo(() => {
    if (page === location.pathname + location.search + location.hash) {
      // Because we opt-into revalidation, don't compute this for the current page
      // since it would always trigger a prefetch of the existing loaders
      return [];
    }

    // Single-fetch is harder :)
    // This parallels the logic in the single fetch data strategy
    let routesParams = new Set<string>();
    let foundOptOutRoute = false;
    nextMatches.forEach((m) => {
      let manifestRoute = manifest.routes[m.route.id];
      if (!manifestRoute || !manifestRoute.hasLoader) {
        return;
      }

      if (
        !newMatchesForData.some((m2) => m2.route.id === m.route.id) &&
        m.route.id in loaderData &&
        routeModules[m.route.id]?.shouldRevalidate
      ) {
        foundOptOutRoute = true;
      } else if (manifestRoute.hasClientLoader) {
        foundOptOutRoute = true;
      } else {
        routesParams.add(m.route.id);
      }
    });

    if (routesParams.size === 0) {
      return [];
    }

    let url = singleFetchUrl(page, "data", unstable_apiServerOrigin);
    // When one or more routes have opted out, we add a _routes param to
    // limit the loaders to those that have a server loader and did not
    // opt out
    if (foundOptOutRoute && routesParams.size > 0) {
      url.searchParams.set(
        "_routes",
        nextMatches
          .filter((m) => routesParams.has(m.route.id))
          .map((m) => m.route.id)
          .join(","),
      );
    }

    return [
      unstable_apiServerOrigin ? url.toString() : url.pathname + url.search,
    ];
  }, [
    loaderData,
    location,
    manifest,
    newMatchesForData,
    nextMatches,
    page,
    routeModules,
    unstable_apiServerOrigin,
  ]);

  let moduleHrefs = React.useMemo(
    () => getModuleLinkHrefs(newMatchesForAssets, manifest),
    [newMatchesForAssets, manifest],
  );

  // needs to be a hook with async behavior because we need the modules, not
  // just the manifest like the other links in here.
  let keyedPrefetchLinks = useKeyedPrefetchLinks(newMatchesForAssets);

  return (
    <>
      {dataHrefs.map((href) => (
        <link key={href} rel="prefetch" as="fetch" href={href} {...linkProps} />
      ))}
      {moduleHrefs.map((href) => (
        <link key={href} rel="modulepreload" href={href} {...linkProps} />
      ))}
      {keyedPrefetchLinks.map(({ key, link }) => (
        // these don't spread `linkProps` because they are full link descriptors
        // already with their own props
        <link
          key={key}
          nonce={linkProps.nonce}
          {...link}
          crossOrigin={
            link.crossOrigin ?? linkProps.crossOrigin ?? manifest.crossOrigin
          }
        />
      ))}
    </>
  );
}

/**
 * Renders all the [`<meta>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/meta)
 * tags created by the route module's [`meta`](../../start/framework/route-module#meta)
 * export. You should render it inside the [`<head>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/head)
 * of your document.
 *
 * @example
 * import { Meta } from "react-router";
 *
 * export default function Root() {
 *   return (
 *     <html>
 *       <head>
 *         <Meta />
 *       </head>
 *     </html>
 *   );
 * }
 *
 * @public
 * @category Components
 * @mode framework
 * @returns A collection of React elements for [`<meta>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/meta)
 * tags
 */
export function Meta(): React.JSX.Element {
  let { isSpaMode, routeModules } = useFrameworkContext();
  let { matches: routerMatches } = useDataRouterState("Meta");
  let { errors, loaderData } = useDataRouterData("Meta");
  let location = useLocation();

  let _matches = getActiveMatches(routerMatches, errors, isSpaMode);

  let error: any = null;
  if (errors) {
    error = errors[_matches[_matches.length - 1].route.id];
  }

  let meta: MetaDescriptor[] = [];
  let leafMeta: MetaDescriptor[] | null = null;
  let matches: MetaMatches = [];
  for (let i = 0; i < _matches.length; i++) {
    let _match = _matches[i];
    let routeId = _match.route.id;
    let data = loaderData[routeId];
    let params = _match.params;
    let routeModule = routeModules[routeId];
    let routeMeta: MetaDescriptor[] | undefined = [];

    let match: MetaMatch = {
      id: routeId,
      loaderData: data,
      meta: [],
      params: _match.params,
      pathname: _match.pathname,
      handle: _match.route.handle,
      error,
    };
    matches[i] = match;

    if (routeModule?.meta) {
      routeMeta =
        typeof routeModule.meta === "function"
          ? (routeModule.meta as MetaFunction)({
              loaderData: data,
              params,
              location,
              matches,
              error,
            })
          : Array.isArray(routeModule.meta)
            ? [...routeModule.meta]
            : routeModule.meta;
    } else if (leafMeta) {
      // We only assign the route's meta to the nearest leaf if there is no meta
      // export in the route. The meta function may return a falsy value which
      // is effectively the same as an empty array.
      routeMeta = [...leafMeta];
    }

    routeMeta = routeMeta || [];
    if (!Array.isArray(routeMeta)) {
      throw new Error(
        "The route at " +
          _match.route.path +
          " returns an invalid value. All route meta functions must " +
          "return an array of meta objects." +
          "\n\nTo reference the meta function API, see https://reactrouter.com/start/framework/route-module#meta",
      );
    }

    match.meta = routeMeta;
    matches[i] = match;
    meta = [...routeMeta];
    leafMeta = meta;
  }

  return (
    <>
      {meta.flat().map((metaProps) => {
        if (!metaProps) {
          return null;
        }

        if ("tagName" in metaProps) {
          let { tagName, ...rest } = metaProps;
          if (!isValidMetaTag(tagName)) {
            console.warn(
              `A meta object uses an invalid tagName: ${tagName}. Expected either 'link' or 'meta'`,
            );
            return null;
          }
          let Comp = tagName;
          return <Comp key={JSON.stringify(rest)} {...rest} />;
        }

        if ("title" in metaProps) {
          return <title key="title">{String(metaProps.title)}</title>;
        }

        if ("charset" in metaProps) {
          metaProps.charSet ??= metaProps.charset;
          delete metaProps.charset;
        }

        if ("charSet" in metaProps && metaProps.charSet != null) {
          return typeof metaProps.charSet === "string" ? (
            <meta key="charSet" charSet={metaProps.charSet} />
          ) : null;
        }

        if ("script:ld+json" in metaProps) {
          try {
            let json = JSON.stringify(metaProps["script:ld+json"]);
            return (
              <script
                key={`script:ld+json:${json}`}
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: escapeHtml(json) }}
              />
            );
          } catch {
            return null;
          }
        }
        return <meta key={JSON.stringify(metaProps)} {...metaProps} />;
      })}
    </>
  );
}

function isValidMetaTag(tagName: unknown): tagName is "meta" | "link" {
  return typeof tagName === "string" && /^(meta|link)$/.test(tagName);
}

/**
 * Tracks whether hydration is finished, so scripts can be skipped
 * during client-side updates.
 */
let isHydrated = false;
export function setIsHydrated() {
  isHydrated = true;
}

/**
 * A couple common attributes:
 *
 * - `<Scripts crossOrigin>` for hosting your static assets on a different
 *   server than your app.
 * - `<Scripts nonce>` to support a [content security policy for scripts](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/script-src)
 * with [nonce-sources](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/Sources#sources)
 * for your [`<script>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/script)
 * tags.
 *
 * You cannot pass through attributes such as [`async`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLScriptElement/async),
 * [`defer`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLScriptElement/defer),
 * [`noModule`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLScriptElement/noModule),
 * [`src`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLScriptElement/src),
 * or [`type`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLScriptElement/type),
 * because they are managed by React Router internally.
 *
 * @category Types
 */
export type ScriptsProps = Omit<
  React.HTMLProps<HTMLScriptElement>,
  | "async"
  | "children"
  | "dangerouslySetInnerHTML"
  | "defer"
  | "noModule"
  | "src"
  | "suppressHydrationWarning"
  | "type"
> & {
  /**
   * A [`nonce`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/nonce)
   * attribute to render on the [`<script>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/script)
   * element. If not provided in Framework Mode, it will default to any
   * {@link ServerRouter | `<ServerRouter nonce>`} prop.
   */
  nonce?: string | undefined;
};

/**
 * Renders the client runtime of your app. It should be rendered inside the
 * [`<body>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/body)
 *  of the document.
 *
 * If server rendering, you can omit `<Scripts/>` and the app will work as a
 * traditional web app without JavaScript, relying solely on HTML and browser
 * behaviors.
 *
 * @example
 * import { Scripts } from "react-router";
 *
 * export default function Root() {
 *   return (
 *     <html>
 *       <head />
 *       <body>
 *         <Scripts />
 *       </body>
 *     </html>
 *   );
 * }
 *
 * @public
 * @category Components
 * @mode framework
 * @param scriptProps Additional props to spread onto the [`<script>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/script)
 * tags, such as [`crossOrigin`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLScriptElement/crossOrigin),
 * [`nonce`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/nonce),
 * etc.
 * @returns A collection of React elements for [`<script>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/script)
 * tags
 */
export function Scripts(scriptProps: ScriptsProps): React.JSX.Element | null {
  let {
    manifest,
    serverHandoffString,
    isSpaMode,
    renderMeta,
    routeDiscovery,
    ssr,
    nonce: contextNonce,
  } = useFrameworkContext();
  let {
    router,
    static: isStatic,
    staticContext,
  } = useDataRouterContext("Scripts");
  let { matches: routerMatches } = useDataRouterState("Scripts");
  let isRSCRouterContext = useIsRSCRouterContext();
  let enableFogOfWar = isFogOfWarEnabled(routeDiscovery, ssr);

  // Fall back to the `nonce` provided via `FrameworkContext` (e.g. from
  // `<ServerRouter nonce>`) when one isn't passed explicitly. This ensures the
  // inline hydration scripts carry a nonce even when `<Scripts>` is rendered
  // internally without props (such as in the default `HydrateFallback`).
  if (scriptProps.nonce == null && contextNonce) {
    scriptProps = { ...scriptProps, nonce: contextNonce };
  }

  // Normally ServerRouter starts the transfer after rendering the shell.
  // If it already visited the transfer, pick it up here instead.
  let pendingStream = renderMeta?.pendingStream;
  if (renderMeta) {
    renderMeta.didRenderScripts = true;
    renderMeta.pendingStream = undefined;
  }

  let matches = getActiveMatches(routerMatches, null, isSpaMode);

  React.useEffect(() => {
    setIsHydrated();
  }, []);

  let initialScripts = React.useMemo(() => {
    if (isRSCRouterContext) {
      return null;
    }

    let streamScript =
      "window.__reactRouterContext.stream = new ReadableStream({" +
      "start(controller){" +
      "window.__reactRouterContext.streamController = controller;" +
      "}" +
      "}).pipeThrough(new TextEncoderStream());";

    if (pendingStream) {
      streamScript += "window.__reactRouterContext.deferredScripts = true;";
    }
    let contextScript = staticContext
      ? `window.__reactRouterContext = ${serverHandoffString};${streamScript}`
      : " ";

    let routeModulesScript = !isStatic
      ? " "
      : `${
          manifest.hmr?.runtime
            ? `import ${JSON.stringify(manifest.hmr.runtime)};`
            : ""
        }${!enableFogOfWar ? `import ${JSON.stringify(manifest.url)}` : ""};
${matches
  .map((match, routeIndex) => {
    let routeVarName = `route${routeIndex}`;
    let manifestEntry = manifest.routes[match.route.id];
    invariant(manifestEntry, `Route ${match.route.id} not found in manifest`);
    let {
      clientActionModule,
      clientLoaderModule,
      clientMiddlewareModule,
      hydrateFallbackModule,
      module,
    } = manifestEntry;

    let chunks: Array<{ module: string; varName: string }> = [
      ...(clientActionModule
        ? [
            {
              module: clientActionModule,
              varName: `${routeVarName}_clientAction`,
            },
          ]
        : []),
      ...(clientLoaderModule
        ? [
            {
              module: clientLoaderModule,
              varName: `${routeVarName}_clientLoader`,
            },
          ]
        : []),
      ...(clientMiddlewareModule
        ? [
            {
              module: clientMiddlewareModule,
              varName: `${routeVarName}_clientMiddleware`,
            },
          ]
        : []),
      ...(hydrateFallbackModule
        ? [
            {
              module: hydrateFallbackModule,
              varName: `${routeVarName}_HydrateFallback`,
            },
          ]
        : []),
      { module, varName: `${routeVarName}_main` },
    ];

    if (chunks.length === 1) {
      return `import * as ${routeVarName} from ${JSON.stringify(module)};`;
    }

    let chunkImportsSnippet = chunks
      .map((chunk) => `import * as ${chunk.varName} from "${chunk.module}";`)
      .join("\n");

    let mergedChunksSnippet = `const ${routeVarName} = {${chunks
      .map((chunk) => `...${chunk.varName}`)
      .join(",")}};`;

    return [chunkImportsSnippet, mergedChunksSnippet].join("\n");
  })
  .join("\n")}
  ${
    enableFogOfWar
      ? // Inline a minimal manifest with the SSR matches
        `window.__reactRouterManifest = ${JSON.stringify(
          getPartialManifest(manifest, router),
          null,
          2,
        )};`
      : ""
  }
  window.__reactRouterRouteModules = {${matches
    .map((match, index) => `${JSON.stringify(match.route.id)}:route${index}`)
    .join(",")}};

import(${JSON.stringify(manifest.entry.module)});`;

    return (
      <>
        <script
          {...scriptProps}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: contextScript }}
          type={undefined}
        />
        <script
          {...scriptProps}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: routeModulesScript }}
          type="module"
          async
        />
      </>
    );
    // disabled deps array because we are purposefully only rendering this once
    // for hydration, after that we want to just continue rendering the initial
    // scripts as they were when the page first loaded
    // eslint-disable-next-line
  }, []);

  let preloads =
    isHydrated || isRSCRouterContext
      ? []
      : [
          // Dedupe through a Set
          ...new Set(
            manifest.entry.imports.concat(
              getModuleLinkHrefs(matches, manifest, {
                includeHydrateFallback: true,
              }),
            ),
          ),
        ];

  let sri = typeof manifest.sri === "object" ? manifest.sri : {};

  warnOnce(
    !isRSCRouterContext,
    "The <Scripts /> element is a no-op when using RSC and can be safely removed.",
  );

  return isHydrated || isRSCRouterContext ? null : (
    <>
      {typeof manifest.sri === "object" ? (
        <script
          {...scriptProps}
          rr-importmap=""
          type="importmap"
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              integrity: sri,
            }),
          }}
        />
      ) : null}
      {!enableFogOfWar ? (
        <link
          rel="modulepreload"
          href={manifest.url}
          crossOrigin={scriptProps.crossOrigin}
          integrity={sri[manifest.url]}
          nonce={scriptProps.nonce}
          suppressHydrationWarning
        />
      ) : null}
      <link
        rel="modulepreload"
        href={manifest.entry.module}
        crossOrigin={scriptProps.crossOrigin}
        integrity={sri[manifest.entry.module]}
        nonce={scriptProps.nonce}
        suppressHydrationWarning
      />
      {preloads.map((path) => (
        <link
          key={path}
          rel="modulepreload"
          href={path}
          crossOrigin={scriptProps.crossOrigin}
          integrity={sri[path]}
          nonce={scriptProps.nonce}
          suppressHydrationWarning
        />
      ))}
      {initialScripts}
      {/* The stream writes server-only script tags. Keep their contents
          outside the tree React reconciles during hydration. */}
      {pendingStream ? (
        <div hidden data-react-router-stream="">
          {pendingStream}
        </div>
      ) : !isStatic && window.__reactRouterContext?.deferredScripts ? (
        <div
          hidden
          data-react-router-stream=""
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: "" }}
        />
      ) : null}
    </>
  );
}

export function mergeRefs<T = any>(
  ...refs: Array<React.MutableRefObject<T> | React.LegacyRef<T>>
): React.RefCallback<T> {
  return (value) => {
    refs.forEach((ref) => {
      if (typeof ref === "function") {
        ref(value);
      } else if (ref != null) {
        (ref as React.MutableRefObject<T | null>).current = value;
      }
    });
  };
}
