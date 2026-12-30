---
title: Route Module
order: 2
unstable: true
---

# Route Module

[MODES: rsc]

<docs-warning>React Server Components support is experimental and subject to breaking changes in minor/patch releases. Please use with caution and pay **very** close attention to release notes for relevant changes.</docs-warning>

## Introduction

Route modules in RSC Framework Mode export the same things as in [Framework Mode][framework-route-module], plus server component versions of the route's components. Each route chooses whether its components render on the client or on the server.

## Client Components

A route's `default` export renders as a client component, as it does in Framework Mode. It can use hooks and event handlers, and its code is sent to the browser:

```tsx filename=app/routes/counter.tsx
import { useState } from "react";
import type { Route } from "./+types/counter";

export async function loader() {
  return { initialCount: 1 };
}

export default function Counter({
  loaderData,
}: Route.ComponentProps) {
  let [count, setCount] = useState(loaderData.initialCount);
  return (
    <button onClick={() => setCount(count + 1)}>
      Count: {count}
    </button>
  );
}
```

You don't add `"use client"` to route modules. React Router splits each module into its server and client parts.

## `ServerComponent`

Export `ServerComponent` instead of `default` to render the route on the server. Its code isn't sent to the browser, it can be `async`, and it can't use hooks or event handlers:

```tsx filename=app/routes/product.tsx
import { Outlet } from "react-router";
import type { Route } from "./+types/product";
import { getProduct } from "../models/product";

export async function loader({ params }: Route.LoaderArgs) {
  return { product: await getProduct(params.id) };
}

export function ServerComponent({
  loaderData,
}: Route.ServerComponentProps) {
  return (
    <>
      <h1>{loaderData.product.name}</h1>
      <Outlet />
    </>
  );
}
```

`ServerComponent` receives `loaderData`, `actionData`, `params`, and `matches`.

To use hooks or event handlers inside a server component, move that part into a [client module][use-client] and render it from the server component:

```tsx filename=app/routes/product/add-to-cart.tsx
"use client";

import { useState } from "react";

export function AddToCart({
  productId,
}: {
  productId: string;
}) {
  let [quantity, setQuantity] = useState(1);
  // ...
}
```

```tsx filename=app/routes/product/route.tsx
import { AddToCart } from "./add-to-cart";
import type { Route } from "./+types/route";

export function ServerComponent({
  loaderData,
}: Route.ServerComponentProps) {
  return (
    <>
      <h1>{loaderData.product.name}</h1>
      <AddToCart productId={loaderData.product.id} />
    </>
  );
}
```

Props passed from a server component to a client component must be serializable by React, so you can't pass functions other than [Server Functions][server-functions].

## Server and Client Exports

Each route component has a server counterpart. A route can export one of each pair, and the build fails if it exports both:

| Client component  | Server component        | Server component props                 |
| ----------------- | ----------------------- | -------------------------------------- |
| `default`         | `ServerComponent`       | `Route.ServerComponentProps`           |
| `ErrorBoundary`   | `ServerErrorBoundary`   | `Route.ServerErrorBoundaryProps`       |
| `HydrateFallback` | `ServerHydrateFallback` | `Route.ServerHydrateFallbackProps`     |
| `Layout`          | `ServerLayout`          | `children` only, so it can't read data |

You can mix them, for example a `ServerComponent` with a client `ErrorBoundary`. See [Errors and Redirects][error-handling] for how the two kinds of error boundary differ.

The other exports run where they do in Framework Mode:

- **Server only:** `loader`, `action`, `middleware`, `headers`
- **Client:** `clientLoader`, `clientAction`, `clientMiddleware`, `shouldRevalidate`, `meta`, `links`, `handle`

Client exports are sent to the browser, so keep secrets out of `meta`, `links`, and `handle`. React Router puts `clientLoader`, `clientAction`, `clientMiddleware`, and `HydrateFallback` in their own chunks, except in the root route.

## Root Route

The root route works the same as in Framework Mode, except that you don't need `<Scripts />`. React Router loads the client entry for you, and `<Scripts />` renders nothing in RSC Framework Mode.

```tsx filename=app/root.tsx
import {
  Links,
  Meta,
  Outlet,
  ScrollRestoration,
} from "react-router";

export function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1"
        />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}
```

## React Router APIs in Server Code

Server components, loaders, actions, middleware, and Server Functions run in React's server environment, where `react-router` provides a smaller set of exports:

- Components: `Await`, `Form`, `Link`, `Links`, `Meta`, `Navigate`, `NavLink`, `Outlet`, `ScrollRestoration`. Apart from `Await`, these render on the client, so props you pass them must be serializable.
- Responses: `data`, `redirect`, `redirectDocument`, `replace`, `isRouteErrorResponse`
- Request and response: [`unstable_getRequest`][get-request], [`unstable_responseHeaders`][response-headers], [`unstable_responseStatus`][response-status]
- Context: `createContext`, `RouterContextProvider`
- Utilities: `href`, `matchRoutes`, `createCookie`, `isCookie`, `createCookieSessionStorage`, `createMemorySessionStorage`, `createSessionStorage`, `createSession`, `isSession`

Hooks such as `useLoaderData` or `useNavigation` aren't available there. Use them in client components.

## `.server` and `.client` Modules

RSC Framework Mode doesn't support [`.server`][server-modules] and [`.client`][client-modules] modules, to avoid confusion with the `"use server"` and `"use client"` directives. Instead, import `"server-only"` in modules that must never reach the browser:

```ts filename=app/utils/db.ts
import "server-only";

// Rest of the module...
```

[`@vitejs/plugin-rsc`][vite-plugin-rsc] handles `"server-only"` and `"client-only"` imports and reports violations at build time, so you don't need to install the [`server-only`][server-only-package] or [`client-only`][client-only-package] packages.

To keep relying on `.server` file names while you migrate, use the [`vite-env-only` plugin][vite-env-only]:

```tsx filename=vite.config.ts
import { unstable_reactRouterRSC as reactRouterRSC } from "@react-router/dev/vite";
import react from "@vitejs/plugin-react";
import rsc from "@vitejs/plugin-rsc";
import { defineConfig } from "vite";
import { denyImports } from "vite-env-only";

export default defineConfig({
  plugins: [
    denyImports({
      client: { files: ["**/.server/*", "**/*.server.*"] },
    }),
    reactRouterRSC(),
    react(),
    rsc(),
  ],
});
```

## HMR

Editing a route component or client component updates it in place and keeps its state. Editing a route module that also exports something other than components to the client, such as `meta`, `shouldRevalidate`, or `clientLoader`, reloads the page instead. Editing server code re-runs the route's loaders and re-renders its server components.

[framework-route-module]: ../framework/route-module
[use-client]: https://react.dev/reference/rsc/use-client
[server-functions]: ./server-functions
[error-handling]: ./error-handling
[get-request]: ../../api/rsc/getRequest
[response-headers]: ../../api/rsc/responseHeaders
[response-status]: ../../api/rsc/responseStatus
[server-modules]: ../../api/framework-conventions/server-modules
[client-modules]: ../../api/framework-conventions/client-modules
[vite-plugin-rsc]: https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-rsc
[server-only-package]: https://www.npmjs.com/package/server-only
[client-only-package]: https://www.npmjs.com/package/client-only
[vite-env-only]: https://github.com/pcattori/vite-env-only
