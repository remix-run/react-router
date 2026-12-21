---
title: Installation
order: 1
unstable: true
---

# Installation

[MODES: rsc]

<docs-warning>React Server Components support is experimental and subject to breaking changes in minor/patch releases. Please use with caution and pay **very** close attention to release notes for relevant changes.</docs-warning>

## Introduction

RSC Framework Mode is [Framework Mode][framework] with [React Server Components][react-server-components] and [Server Functions][react-server-functions]. You keep `routes.ts`, route modules, loaders, actions, middleware, and type generation, and you can also:

- render routes as [Server Components][route-module-server-component] that never ship their code to the browser
- return React elements from loaders and actions
- call [Server Functions][server-functions] (`"use server"`) from forms and client components

If you're new to React Server Components, read the React docs on [Server Components][react-server-components] and the [`"use client"`][use-client] and [`"use server"`][use-server] directives first.

## Create a New App

Start from the RSC Framework Mode template:

```shellscript
npx create-react-router@latest --template remix-run/react-router-templates/unstable_rsc-framework-mode
```

Then start the dev server:

```shellscript
cd my-react-router-app
npm i
npm run dev
```

## Vite Configuration

RSC Framework Mode uses its own Vite plugin, `unstable_reactRouterRSC`, together with [`@vitejs/plugin-rsc`][vite-plugin-rsc] and [`@vitejs/plugin-react`][vite-plugin-react]:

```shellscript
npm i -D @react-router/dev @vitejs/plugin-rsc @vitejs/plugin-react
```

```ts filename=vite.config.ts
import { unstable_reactRouterRSC as reactRouterRSC } from "@react-router/dev/vite";
import react from "@vitejs/plugin-react";
import rsc from "@vitejs/plugin-rsc";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [reactRouterRSC(), react(), rsc()],
});
```

The plugin order matters:

- `rsc()` must come after `reactRouterRSC()`, or Vite fails to start.
- `react()` provides Fast Refresh, which the RSC plugin doesn't include.
- If you use MDX routes, the MDX plugin (`@mdx-js/rollup` v3.1.1+) must come before `reactRouterRSC()`, or Vite fails to start. Components exported from MDX routes render as server components, so move anything that uses hooks into a [client module][use-client].

## What Stays the Same

These work the same way as in Framework Mode, so their Framework Mode guides apply:

- [Routing][routing] with `routes.ts`, including [`flatRoutes()`][file-route-conventions]
- [Navigating][navigating] and [Pending UI][pending-ui]
- [Middleware][middleware], with the [extra rules for Server Functions][server-functions-middleware]
- `react-router.config.ts`, except for the [unsupported options][limitations]
- [Type generation][type-safety] with `+types` files

The rest of this guide covers what's different: [route modules][route-module], [data loading][data-loading], [Server Functions][server-functions], [errors and redirects][error-handling], [rendering strategies][rendering], and [deploying][deploying]. To move an existing app, see [Migrating from Framework Mode][migrating].

[framework]: ../framework/installation
[react-server-components]: https://react.dev/reference/rsc/server-components
[react-server-functions]: https://react.dev/reference/rsc/server-functions
[use-client]: https://react.dev/reference/rsc/use-client
[use-server]: https://react.dev/reference/rsc/use-server
[vite-plugin-rsc]: https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-rsc
[vite-plugin-react]: https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-react
[routing]: ../framework/routing
[file-route-conventions]: ../../how-to/file-route-conventions
[navigating]: ../framework/navigating
[pending-ui]: ../framework/pending-ui
[middleware]: ../../how-to/middleware
[type-safety]: ../../how-to/route-module-type-safety
[route-module]: ./route-module
[route-module-server-component]: ./route-module#servercomponent
[data-loading]: ./data-loading
[server-functions]: ./server-functions
[server-functions-middleware]: ./server-functions#middleware
[error-handling]: ./error-handling
[rendering]: ./rendering
[deploying]: ./deploying
[migrating]: ./migrating
[limitations]: ./limitations
