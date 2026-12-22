---
title: Rendering Strategies
order: 6
unstable: true
---

# Rendering Strategies

[MODES: rsc]

<docs-warning>React Server Components support is experimental and subject to breaking changes in minor/patch releases. Please use with caution and pay **very** close attention to release notes for relevant changes.</docs-warning>

## Introduction

RSC Framework Mode server renders by default. You can also pre-render pages at build time. Because route components arrive in RSC payloads that the server or the pre-render step creates, there's no client-only rendering of pages that weren't pre-rendered.

## Server Side Rendering

With the default `ssr: true`, every document request renders the HTML on the server, and every client navigation fetches an RSC payload for the new page from the server.

## Static Pre-rendering

Set `prerender` in `react-router.config.ts` to render pages at build time, as in [Framework Mode][framework-prerendering]. It accepts `true`, a list of paths, a function that receives `getStaticPaths`, or `{ paths, concurrency }`:

```ts filename=react-router.config.ts
import type { Config } from "@react-router/dev/config";

export default {
  prerender: ["/", "/about", "/blog/hello-world"],
} satisfies Config;
```

For each path, the build writes the HTML document to `build/client/<path>/index.html` and the RSC payload used by client navigations to `build/client/<path>.rsc` (`build/client/_.rsc` for `/`). A redirect is written as an HTML page with a `<meta http-equiv="refresh">` tag.

With `ssr: true`, the server still handles paths you didn't pre-render.

## `ssr: false`

With `ssr: false`, the build doesn't need a server at runtime. Only pre-rendered pages can render:

- Pre-render every page your app should serve, with `prerender: true` for static paths or a list of paths for dynamic ones.
- The build also writes `build/client/__spa-fallback.html` and `__spa-fallback.rsc`, which render the root route's 404 error boundary. Configure your host to serve `__spa-fallback.html` for URLs that don't match a file.
- Navigating to a page that wasn't pre-rendered fails, because there's no server to create its RSC payload.

Loaders, actions, and Server Functions can't run at runtime with `ssr: false`.

## Route Discovery

React Router discovers routes lazily as the user navigates by default, as in [Framework Mode][lazy-route-discovery]. Set `routeDiscovery: { mode: "initial" }` to send every route with the first document instead. With `ssr: false`, discovery is always `"initial"`.

Unlike Framework Mode, there's no `/__manifest` default. Route manifests are requested from URLs ending in `.manifest` (`/_.manifest` for `/`), so your routes can't serve URLs with that suffix. Set `routeDiscovery: { mode: "lazy", manifestPath: "/custom-manifest" }` to request them from `<basename>/custom-manifest` instead, which frees the suffix for your routes.

[framework-prerendering]: ../../how-to/pre-rendering
[lazy-route-discovery]: ../../explanation/lazy-route-discovery
