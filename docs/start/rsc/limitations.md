---
title: Limitations
order: 9
unstable: true
---

# Limitations

[MODES: rsc]

<docs-warning>React Server Components support is experimental and subject to breaking changes in minor/patch releases. Please use with caution and pay **very** close attention to release notes for relevant changes.</docs-warning>

This page lists what works differently or isn't available in RSC Framework Mode compared to [Framework Mode][framework].

## Config

The build fails if `react-router.config.ts` sets any of these:

- `buildEnd`
- `presets`
- `serverBundles`
- `ssr: "unstable_api-only"` ([API-only Mode][api-only])

Other options behave differently:

- `splitRouteModules: false` has no effect. Client exports are always split into their own chunks, and `splitRouteModules: "enforce"` is supported.
- `ssr: false` only serves [pre-rendered pages][rendering-ssr-false], and the fallback page is always `__spa-fallback.html`.
- Without `routeDiscovery.manifestPath`, route manifests are requested from URLs ending in `.manifest` instead of `/__manifest`, so routes can't serve those URLs. See [Route Discovery][rendering-route-discovery].
- `future.unstable_customRouteDiscovery` has no effect, and [`unstable_useRouteDiscovery`][route-discovery] isn't supported.

## Route Modules

- [`.server` and `.client` modules][server-client-modules] aren't supported. Use `"server-only"` and `"client-only"` imports instead.
- `ServerLayout` receives only `children`, and there's no `Route.ServerLayoutProps` type.
- `ServerErrorBoundary` receives `error` only for errors thrown by loaders, actions, and middleware. See [Error Boundaries][error-boundaries].
- `<Scripts />` renders nothing and can be removed.

## Runtime APIs

- `entry.server.tsx` isn't used. Use [`entry.rsc.tsx`][entry-rsc] and [`entry.ssr.tsx`][entry-ssr] instead, and the `onError` option of `unstable_matchRSCServerRequest` instead of `handleError`.
- [`HydratedRouter`][hydrated-router] isn't used, so its `onError`, `unstable_instrumentations`, and [`unstable_fetch`][custom-fetch] props aren't available. `RSCHydratedRouter` and `createCallServer` accept a `fetch` function and `RSCHydratedRouter` accepts `getContext`, in a custom [`entry.client.tsx`][entry-client].
- Server [instrumentation][instrumentation] isn't supported.
- `dataStrategy` and `patchRoutesOnNavigation` can't be customized.
- [`useNavigation`][use-navigation] doesn't track [Server Function][server-functions] calls.

## Deployment

- The `createRequestHandler` functions in `@react-router/node`, `@react-router/express`, and `@react-router/cloudflare` don't work with the RSC server build, and there's no `getLoadContext`. See [Deploying][deploying].
- There's no official template for runtimes other than Node.js.
- `react-router-serve` doesn't compress RSC responses.

[framework]: ../framework/installation
[api-only]: ../../how-to/pre-rendering#pre-rendering-with-api-only-mode-unstable
[rendering-ssr-false]: ./rendering#ssr-false
[rendering-route-discovery]: ./rendering#route-discovery
[route-discovery]: ../../how-to/route-discovery
[server-client-modules]: ./route-module#server-and-client-modules
[error-boundaries]: ./error-handling#error-boundaries
[entry-rsc]: ../../api/rsc/entry.rsc.tsx
[entry-ssr]: ../../api/rsc/entry.ssr.tsx
[entry-client]: ../../api/rsc/entry.client.tsx
[hydrated-router]: ../../api/framework-routers/HydratedRouter
[custom-fetch]: ../../how-to/custom-fetch
[instrumentation]: ../../how-to/instrumentation
[use-navigation]: ../../api/hooks/useNavigation
[server-functions]: ./server-functions
[deploying]: ./deploying
