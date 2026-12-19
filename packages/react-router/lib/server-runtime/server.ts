import type { StaticHandler, StaticHandlerContext } from "../router/router";
import type { ErrorResponse } from "../router/utils";
import {
  defaultMapRouteProperties,
  isRouteErrorResponse,
  ErrorResponseImpl,
  RouterContextProvider,
  stripBasename,
  removeTrailingSlash,
} from "../router/utils";
import {
  getStaticContextFromError,
  createStaticHandler,
  isRedirectResponse,
  isResponse,
  isMutationMethod,
} from "../router/router";
import type { HandleErrorFunction, ServerBuild } from "./build";
import type { CriticalCss, EntryContext } from "../dom/ssr/entry";
import { createEntryRouteModules } from "./entry";
import { sanitizeErrors, serializeError } from "./errors";
import { ServerMode, isServerMode } from "./mode";
import type { RouteMatch } from "./routeMatching";
import { matchServerRoutes } from "./routeMatching";
import type { ServerRoute, ServerRouteManifest } from "./routes";
import { createStaticHandlerDataRoutes } from "./routes";
import type { ServerRouteModule } from "../dom/ssr/routeModules";
import type { ServerHandoff } from "./serverHandoff";
import { createServerHandoffString } from "./serverHandoff";
import { getBuildTimeHeader, getDevServerHooks } from "./dev";
import {
  encodeViaTurboStream,
  singleFetchAction,
  singleFetchLoaders,
  SERVER_NO_BODY_STATUS_CODES,
  generateSingleFetchRedirectResponse,
} from "./single-fetch";
import { getDocumentHeaders } from "./headers";
import type { EntryRoute } from "../dom/ssr/routes";
import {
  URL_LIMIT,
  MANIFEST_MATCH_COST_LIMIT,
  MANIFEST_PATH_THRESHOLD,
  getManifestPath,
  isFogOfWarEnabled,
  shouldUseInitialRouteDiscovery,
} from "../dom/ssr/fog-of-war";
import type { InstrumentRequestHandlerFunction } from "../router/instrumentation";
import {
  instrumentationResultMetaContext,
  instrumentHandler,
} from "../router/instrumentation";
import { createDataFunctionUrl, getRoutePattern } from "../router/utils";
import { throwIfPotentialCSRFAttack } from "../actions";
import { getNormalizedPath } from "./urls";

export type RequestHandler = (
  request: Request,
  loadContext?: RouterContextProvider,
) => Promise<Response>;

export type CreateRequestHandlerFunction = (
  build: ServerBuild | (() => ServerBuild | Promise<ServerBuild>),
  mode?: string,
) => RequestHandler;

function hasLazyServerRoutes(routes: ServerRouteManifest): boolean {
  return Object.values(routes).some((route) => route?.load != null);
}

async function loadLazyServerRoutes(
  routes: ServerRouteManifest,
  routeIds: Iterable<string>,
): Promise<void> {
  let loads: Promise<void>[] = [];
  for (let id of routeIds) {
    let route = routes[id];
    if (route?.load) {
      let load = route.load;
      loads.push(
        load().then((mod) => {
          route.module = mod;
        }),
      );
    }
  }
  if (loads.length > 0) {
    await Promise.all(loads);
  }
}

function derive(build: ServerBuild, mode?: string) {
  let serverMode = isServerMode(mode) ? mode : ServerMode.Production;
  let hasLazyRoutes = hasLazyServerRoutes(build.routes);
  let handlerRouteModules = new Map<string, ServerRouteModule>();
  let createHandler = () => {
    if (hasLazyRoutes) {
      handlerRouteModules = new Map();
      for (let [id, route] of Object.entries(build.routes)) {
        if (route) {
          handlerRouteModules.set(id, route.module);
        }
      }
    }
    return createStaticHandler(createStaticHandlerDataRoutes(build.routes), {
      basename: build.basename,
      mapRouteProperties: defaultMapRouteProperties,
      instrumentations: build.entry.module.instrumentations,
      future: build.future,
    });
  };
  let staticHandler = createHandler();

  let errorHandler =
    build.entry.module.handleError ||
    ((error, { request }) => {
      if (serverMode !== ServerMode.Test && !request.signal.aborted) {
        console.error(
          // @ts-expect-error This is "private" from users but intended for internal use
          isRouteErrorResponse(error) && error.error ? error.error : error,
        );
      }
    });
  let requestHandlerInstrumentations = build.entry.module.instrumentations
    ?.map((i) => i.handler)
    .filter(Boolean) as InstrumentRequestHandlerFunction[];

  let requestHandler: RequestHandler = async (request, initialContext) => {
    let params: RouteMatch<ServerRoute>["params"] = {};
    let loadContext: RouterContextProvider;

    let handleError = (error: unknown) => {
      if (mode === ServerMode.Development) {
        getDevServerHooks()?.processRequestError?.(error);
      }

      errorHandler(error, {
        context: loadContext,
        params,
        request,
      });
    };

    if (initialContext && !(initialContext instanceof RouterContextProvider)) {
      let error = new Error(
        "Invalid `context` value provided to `handleRequest`. You must " +
          "return an instance of `RouterContextProvider` from your " +
          "`getLoadContext` function.",
      );
      handleError(error);
      return returnLastResortErrorResponse(error, serverMode);
    }
    loadContext = initialContext || new RouterContextProvider();

    let requestUrl = new URL(request.url);
    let normalizedPath = getNormalizedPath(request);
    let normalizedPathname = normalizedPath.pathname;
    let isSpaMode =
      getBuildTimeHeader(request, "X-React-Router-SPA-Mode") === "yes";

    // When runtime document SSR is disabled, make our dev server behave like
    // the deployed pre-rendered site would.
    if (!build.ssr || build.unstable_apiOnly) {
      // Decode the URL path before checking against the prerender config.
      // Fall back to the raw path on a malformed percent-encoding, the same
      // way route matching does.
      let decodedPath = normalizedPathname;
      try {
        decodedPath = decodeURI(normalizedPathname);
      } catch {}

      if (build.basename && build.basename !== "/") {
        let strippedPath = stripBasename(decodedPath, build.basename);
        if (strippedPath == null) {
          errorHandler(
            new ErrorResponseImpl(
              404,
              "Not Found",
              `Refusing to prerender the \`${decodedPath}\` path because it does ` +
                `not start with the basename \`${build.basename}\``,
            ),
            {
              context: loadContext,
              params,
              request,
            },
          );
          return new Response("Not Found", {
            status: 404,
            statusText: "Not Found",
          });
        }
        decodedPath = strippedPath;
      }

      // Without API-only mode, this file only runs during dev or prerendering
      // because we delete the server build at the end of the build.
      if (build.prerender.length === 0) {
        // Without prerendered paths, render the SPA fallback.
        isSpaMode = true;
      } else if (
        !build.prerender.some(
          (p) => removeTrailingSlash(p) === removeTrailingSlash(decodedPath),
        )
      ) {
        if (requestUrl.pathname.endsWith(".data") && !build.unstable_apiOnly) {
          // API-only builds can serve runtime data for non-prerendered routes.
          // Otherwise, 404 on non-pre-rendered `.data` requests.
          errorHandler(
            new ErrorResponseImpl(
              404,
              "Not Found",
              `Refusing to SSR the path \`${decodedPath}\` because \`ssr:false\` is set and the path is not included in the \`prerender\` config, so in production the path will be a 404.`,
            ),
            {
              context: loadContext,
              params,
              request,
            },
          );
          return new Response("Not Found", {
            status: 404,
            statusText: "Not Found",
          });
        } else {
          // Serve a SPA fallback for non-pre-rendered document requests
          isSpaMode = true;
        }
      }
    }

    // Manifest request for fog of war
    let manifestUrl = getManifestPath(
      build.routeDiscovery.manifestPath,
      build.basename,
    );
    if (
      build.routeDiscovery.mode === "lazy" &&
      requestUrl.pathname === manifestUrl
    ) {
      try {
        let res = await handleManifestRequest(build, staticHandler, requestUrl);
        return res;
      } catch (e) {
        handleError(e);
        return new Response("Unknown Server Error", { status: 500 });
      }
    }

    if (
      build.unstable_apiOnly &&
      serverMode !== ServerMode.Development &&
      !requestUrl.pathname.endsWith(".data") &&
      getBuildTimeHeader(request, "X-React-Router-SPA-Mode") !== "yes" &&
      getBuildTimeHeader(request, "X-React-Router-Prerender") !== "yes"
    ) {
      return new Response(null, {
        status: 404,
        statusText: "Not Found",
      });
    }

    let matches = matchServerRoutes(
      build.routes,
      staticHandler,
      normalizedPathname,
    );
    let requestStaticHandler = staticHandler;
    if (hasLazyRoutes) {
      let routeIds = new Set<string>();
      if (build.routes["root"]) {
        routeIds.add("root");
      }
      if (matches) {
        for (let match of matches) {
          routeIds.add(match.route.id);
        }
      }
      await loadLazyServerRoutes(build.routes, routeIds);
      let needsRebuild = false;
      for (let id of routeIds) {
        let route = build.routes[id];
        if (route && handlerRouteModules.get(id) !== route.module) {
          needsRebuild = true;
          break;
        }
      }
      if (needsRebuild) {
        staticHandler = createHandler();
      }
      requestStaticHandler = staticHandler;
    }
    if (matches && matches.length > 0) {
      Object.assign(params, matches[0].params);
    }
    if (requestHandlerInstrumentations?.length) {
      loadContext.set(instrumentationResultMetaContext, {
        url: createDataFunctionUrl(request, normalizedPath),
        pattern: matches ? getRoutePattern(matches) : "",
        params: matches?.[0]?.params ? { ...matches[0].params } : {},
      });
    }

    let response: Response;
    if (requestUrl.pathname.endsWith(".data")) {
      response = await handleSingleFetchRequest(
        serverMode,
        build,
        requestStaticHandler,
        request,
        loadContext,
        handleError,
      );

      if (isRedirectResponse(response)) {
        response = generateSingleFetchRedirectResponse(
          response,
          request,
          build,
          serverMode,
        );
      }

      if (build.entry.module.handleDataRequest) {
        response = await build.entry.module.handleDataRequest(response, {
          context: loadContext,
          params: matches ? matches[0].params : {},
          request,
        });

        if (isRedirectResponse(response)) {
          response = generateSingleFetchRedirectResponse(
            response,
            request,
            build,
            serverMode,
          );
        }
      }
    } else if (
      !isSpaMode &&
      matches &&
      matches[matches.length - 1].route.module.default == null &&
      matches[matches.length - 1].route.module.ErrorBoundary == null
    ) {
      response = await handleResourceRequest(
        serverMode,
        build,
        requestStaticHandler,
        matches.slice(-1)[0].route.id,
        request,
        loadContext,
        handleError,
      );
    } else {
      let { pathname } = requestUrl;

      let criticalCss: CriticalCss | undefined = undefined;
      if (build.unstable_getCriticalCss) {
        criticalCss = await build.unstable_getCriticalCss({ pathname });
      } else if (
        mode === ServerMode.Development &&
        getDevServerHooks()?.getCriticalCss
      ) {
        criticalCss = await getDevServerHooks()?.getCriticalCss?.(pathname);
      }

      response = await handleDocumentRequest(
        serverMode,
        build,
        requestStaticHandler,
        request,
        loadContext,
        handleError,
        isSpaMode,
        criticalCss,
      );
    }

    if (request.method === "HEAD") {
      // Cancel the dropped body so its stream (e.g. an open file) is released
      response.body?.cancel().catch(() => {});
      return new Response(null, {
        headers: response.headers,
        status: response.status,
        statusText: response.statusText,
      });
    }

    return response;
  };

  if (requestHandlerInstrumentations?.length) {
    requestHandler = instrumentHandler(
      requestHandler,
      requestHandlerInstrumentations,
    );
  }

  return {
    serverMode,
    staticHandler,
    errorHandler,
    requestHandler,
  };
}

/**
 * Creates a request handler for a React Router server build.
 *
 * This is a low-level API used by server adapters to translate incoming
 * requests into React Router responses.
 *
 * @category Utils
 * @param build The server build, or a function that resolves to the server
 * build, used to handle requests.
 * @param mode The mode in which the server build is running.
 * @returns A request handler that returns a response for each incoming request.
 */
export const createRequestHandler: CreateRequestHandlerFunction = (
  build,
  mode,
) => {
  let _build: ServerBuild;
  let serverMode: ServerMode;
  let staticHandler: StaticHandler;
  let errorHandler: HandleErrorFunction;
  let _requestHandler: RequestHandler;

  return async function requestHandler(request, initialContext) {
    _build = typeof build === "function" ? await build() : build;

    if (typeof build === "function") {
      let derived = derive(_build, mode);
      serverMode = derived.serverMode;
      staticHandler = derived.staticHandler;
      errorHandler = derived.errorHandler;
      _requestHandler = derived.requestHandler;
    } else if (
      !serverMode ||
      !staticHandler ||
      !errorHandler ||
      !_requestHandler
    ) {
      let derived = derive(_build, mode);
      serverMode = derived.serverMode;
      staticHandler = derived.staticHandler;
      errorHandler = derived.errorHandler;
      _requestHandler = derived.requestHandler;
    }

    return _requestHandler(request, initialContext);
  };
};

async function handleManifestRequest(
  build: ServerBuild,
  staticHandler: StaticHandler,
  url: URL,
) {
  if (url.toString().length > URL_LIMIT) {
    return new Response(null, {
      statusText: "Bad Request",
      status: 400,
    });
  }

  if (build.assets.version !== url.searchParams.get("version")) {
    return new Response(null, {
      status: 204,
      headers: {
        "X-Remix-Reload-Document": "true",
      },
    });
  }

  let patches: Record<string, EntryRoute> = {};
  let headers = { "Cache-Control": "public, max-age=31536000, immutable" };

  if (url.searchParams.has("paths")) {
    let pathParam = url.searchParams.get("paths") || "";
    let paths = new Set(
      pathParam
        .split(",")
        .filter(Boolean)
        .map((path) => (path.startsWith("/") ? path : `/${path}`)),
    );
    // Each path can scan every candidate branch, so respond with all routes
    // once the batch is both large and over the matching budget. The client
    // then switches to initial discovery.
    if (
      paths.size > MANIFEST_PATH_THRESHOLD &&
      paths.size * (staticHandler._matchCost ?? 0) > MANIFEST_MATCH_COST_LIMIT
    ) {
      return Response.json(build.assets.routes, {
        headers: { ...headers, "X-React-Router-Route-Discovery": "initial" },
      });
    }
    for (let path of paths) {
      let matches = matchServerRoutes(build.routes, staticHandler, path);
      if (matches) {
        for (let match of matches) {
          let routeId = match.route.id;
          let route = build.assets.routes[routeId];
          if (route) {
            patches[routeId] = route;
          }
        }
      }
    }

    return Response.json(patches, { headers });
  }

  return new Response("Invalid Request", { status: 400 });
}

async function handleSingleFetchRequest(
  serverMode: ServerMode,
  build: ServerBuild,
  staticHandler: StaticHandler,
  request: Request,
  loadContext: RouterContextProvider,
  handleError: (err: unknown) => void,
): Promise<Response> {
  let response = isMutationMethod(request.method)
    ? await singleFetchAction(
        build,
        serverMode,
        staticHandler,
        request,
        loadContext,
        handleError,
      )
    : await singleFetchLoaders(
        build,
        serverMode,
        staticHandler,
        request,
        loadContext,
        handleError,
      );

  return response;
}

async function handleDocumentRequest(
  serverMode: ServerMode,
  build: ServerBuild,
  staticHandler: StaticHandler,
  request: Request,
  loadContext: RouterContextProvider,
  handleError: (err: unknown) => void,
  isSpaMode: boolean,
  criticalCss?: CriticalCss,
) {
  try {
    if (isMutationMethod(request.method)) {
      try {
        throwIfPotentialCSRFAttack(
          request,
          Array.isArray(build.allowedActionOrigins)
            ? build.allowedActionOrigins
            : [],
        );
      } catch (e) {
        handleError(e);
        return new Response("Bad Request", { status: 400 });
      }
    }
    let result = await staticHandler.query(request, {
      requestContext: loadContext,
      generateMiddlewareResponse: async (query) => {
        try {
          let innerResult = await query(request);
          if (!isResponse(innerResult)) {
            innerResult = await renderHtml(innerResult, isSpaMode);
          }
          return innerResult;
        } catch (error: unknown) {
          handleError(error);
          return new Response(null, { status: 500 });
        }
      },
      normalizePath: (r) => getNormalizedPath(r),
    });

    if (!isResponse(result)) {
      result = await renderHtml(result, isSpaMode);
    }
    return result;
  } catch (error: unknown) {
    handleError(error);
    return new Response(null, { status: 500 });
  }

  async function renderHtml(context: StaticHandlerContext, isSpaMode: boolean) {
    let headers = getDocumentHeaders(context, build);

    // Skip response body for unsupported status codes
    if (SERVER_NO_BODY_STATUS_CODES.has(context.statusCode)) {
      return new Response(null, { status: context.statusCode, headers });
    }

    // Sanitize errors outside of development environments
    if (context.errors) {
      Object.values(context.errors).forEach((err) => {
        // @ts-expect-error This is "private" from users but intended for internal use
        if (!isRouteErrorResponse(err) || err.error) {
          handleError(err);
        }
      });
      context.errors = sanitizeErrors(context.errors, serverMode);
    }

    // Server UI state to send to the client.
    // - When single fetch is enabled, this is streamed down via `serverHandoffStream`
    // - Otherwise it's stringified into `serverHandoffString`
    let state = {
      loaderData: context.loaderData,
      actionData: context.actionData,
      errors: context.errors,
    };
    let routeDiscovery = build.routeDiscovery;
    if (
      isFogOfWarEnabled(routeDiscovery, build.ssr) &&
      shouldUseInitialRouteDiscovery(
        context.location.pathname,
        staticHandler._matchCost,
      )
    ) {
      // Keep this response and its client router on the existing full-manifest
      // path without changing discovery for other requests using this build.
      routeDiscovery = { ...routeDiscovery, mode: "initial" };
    }
    let baseServerHandoff: ServerHandoff = {
      basename: build.basename,
      future: build.future,
      routeDiscovery,
      ssr: build.ssr,
      isSpaMode,
      unstable_apiOnly: build.unstable_apiOnly,
      unstable_apiServerOrigin: build.unstable_apiServerOrigin,
    };
    let entryContext: EntryContext = {
      manifest: build.assets,
      branches: [],
      routeModules: createEntryRouteModules(build.routes),
      staticHandlerContext: context,
      criticalCss,
      serverHandoffString: createServerHandoffString({
        ...baseServerHandoff,
        criticalCss,
      }),
      serverHandoffStream: encodeViaTurboStream(
        state,
        request.signal,
        build.entry.module.streamTimeout,
        serverMode,
      ),
      renderMeta: {},
      future: build.future,
      ssr: build.ssr,
      routeDiscovery,
      isSpaMode,
      unstable_apiOnly: build.unstable_apiOnly,
      unstable_apiServerOrigin: build.unstable_apiServerOrigin,
      serializeError: (err) => serializeError(err, serverMode),
    };

    let handleDocumentRequestFunction = build.entry.module.default;
    try {
      return await handleDocumentRequestFunction(
        request,
        context.statusCode,
        headers,
        entryContext,
        loadContext,
      );
    } catch (error: unknown) {
      handleError(error);

      let errorForSecondRender = error;

      // If they threw a response, unwrap it into an ErrorResponse like we would
      // have for a loader/action
      if (isResponse(error)) {
        try {
          let data = await unwrapResponse(error);
          errorForSecondRender = new ErrorResponseImpl(
            error.status,
            error.statusText,
            data,
          );
        } catch {
          // If we can't unwrap the response - just leave it as-is
        }
      }

      // Get a new StaticHandlerContext that contains the error at the right boundary
      context = getStaticContextFromError(
        staticHandler.dataRoutes,
        context,
        errorForSecondRender,
      );

      // Sanitize errors outside of development environments
      if (context.errors) {
        context.errors = sanitizeErrors(context.errors, serverMode);
      }

      // Get a new entryContext for the second render pass
      // Server UI state to send to the client.
      // - When single fetch is enabled, this is streamed down via `serverHandoffStream`
      // - Otherwise it's stringified into `serverHandoffString`
      let state = {
        loaderData: context.loaderData,
        actionData: context.actionData,
        errors: context.errors,
      };
      entryContext = {
        ...entryContext,
        branches: [],
        staticHandlerContext: context,
        serverHandoffString: createServerHandoffString(baseServerHandoff),
        serverHandoffStream: encodeViaTurboStream(
          state,
          request.signal,
          build.entry.module.streamTimeout,
          serverMode,
        ),
        renderMeta: {},
      };

      try {
        return await handleDocumentRequestFunction(
          request,
          context.statusCode,
          headers,
          entryContext,
          loadContext,
        );
      } catch (error: any) {
        handleError(error);
        return returnLastResortErrorResponse(error, serverMode);
      }
    }
  }
}

async function handleResourceRequest(
  serverMode: ServerMode,
  build: ServerBuild,
  staticHandler: StaticHandler,
  routeId: string,
  request: Request,
  loadContext: RouterContextProvider,
  handleError: (err: unknown) => void,
) {
  try {
    // Note we keep the routeId here to align with the Remix handling of
    // resource routes which doesn't take ?index into account and just takes
    // the leaf match
    let result = await staticHandler.queryRoute(request, {
      routeId,
      requestContext: loadContext,
      generateMiddlewareResponse: async (queryRoute) => {
        try {
          let innerResult = await queryRoute(request);
          return handleQueryRouteResult(innerResult);
        } catch (error) {
          return handleQueryRouteError(error);
        }
      },
      normalizePath: (r) => getNormalizedPath(r),
    });

    return handleQueryRouteResult(result);
  } catch (error: unknown) {
    return handleQueryRouteError(error);
  }

  function handleQueryRouteResult(
    result: Awaited<ReturnType<StaticHandler["queryRoute"]>>,
  ) {
    if (isResponse(result)) {
      return result;
    }

    if (typeof result === "string") {
      return new Response(result);
    }

    return Response.json(result);
  }

  function handleQueryRouteError(error: unknown) {
    if (isResponse(error)) {
      return error;
    }

    if (isRouteErrorResponse(error)) {
      handleError(error);
      return errorResponseToJson(error, serverMode);
    }

    if (
      error instanceof Error &&
      error.message === "Expected a response from queryRoute"
    ) {
      let newError = new Error(
        "Expected a Response to be returned from resource route handler",
      );
      handleError(newError);
      return returnLastResortErrorResponse(newError, serverMode);
    }

    handleError(error);
    return returnLastResortErrorResponse(error, serverMode);
  }
}

function errorResponseToJson(
  errorResponse: ErrorResponse,
  serverMode: ServerMode,
): Response {
  return Response.json(
    serializeError(
      // @ts-expect-error This is "private" from users but intended for internal use
      errorResponse.error || new Error("Unexpected Server Error"),
      serverMode,
    ),
    {
      status: errorResponse.status,
      statusText: errorResponse.statusText,
    },
  );
}

function returnLastResortErrorResponse(error: any, serverMode?: ServerMode) {
  let message = "Unexpected Server Error";

  if (serverMode !== ServerMode.Production) {
    message += `\n\n${String(error)}`;
  }

  // Good grief folks, get your act together 😂!
  return new Response(message, {
    status: 500,
    headers: {
      "Content-Type": "text/plain",
    },
  });
}

function unwrapResponse(response: Response) {
  let contentType = response.headers.get("Content-Type");
  // Check between word boundaries instead of startsWith() due to the last
  // paragraph of https://httpwg.org/specs/rfc9110.html#field.content-type
  return contentType && /\bapplication\/json\b/.test(contentType)
    ? response.body == null
      ? null
      : response.json()
    : response.text();
}
