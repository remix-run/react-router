---
title: Migrating from Framework Mode
order: 8
unstable: true
---

# Migrating from Framework Mode

[MODES: rsc]

<docs-warning>React Server Components support is experimental and subject to breaking changes in minor/patch releases. Please use with caution and pay **very** close attention to release notes for relevant changes.</docs-warning>

## Introduction

Route modules from a Framework Mode app work in RSC Framework Mode without changes: their `default` exports keep rendering as client components. Most of the migration is build and server configuration. After that, you can move routes to [server components][server-component] one at a time.

Check the [limitations][limitations] first to make sure your app doesn't depend on something RSC Framework Mode doesn't support.

## 1. Install the Vite Plugins

```shellscript
npm i -D @vitejs/plugin-rsc @vitejs/plugin-react
```

## 2. Update `vite.config.ts`

Replace `reactRouter()` with `reactRouterRSC()`, followed by `react()` and `rsc()`:

```diff filename=vite.config.ts
-import { reactRouter } from "@react-router/dev/vite";
+import { unstable_reactRouterRSC as reactRouterRSC } from "@react-router/dev/vite";
+import react from "@vitejs/plugin-react";
+import rsc from "@vitejs/plugin-rsc";
 import { defineConfig } from "vite";

 export default defineConfig({
-  plugins: [reactRouter()],
+  plugins: [reactRouterRSC(), react(), rsc()],
 });
```

## 3. Replace Custom Entry Files

RSC Framework Mode uses different entry files:

- `app/entry.server.tsx` isn't used. Move error reporting from its `handleError` export to the `onError` option in a custom [`entry.rsc.tsx`][entry-rsc].
- `app/entry.client.tsx` is still picked up, but must use the RSC client APIs. Delete it, or replace it with the output of `react-router reveal entry.client` and reapply your changes. See [`entry.client.tsx`][entry-client].

## 4. Update the Server

If you use `react-router-serve`, it detects the RSC build, so no change is needed. If you use a custom server with `@react-router/express`, `@react-router/node`, or another adapter, switch to `createRequestListener` from `@remix-run/node-fetch-server` and the build's `fetch` export. Values from `getLoadContext` move to a [`RouterContextProvider`][router-context-provider] that you pass to `build.fetch(request, context)`. See [Deploying][deploying].

## 5. Replace `.server` and `.client` Modules

RSC Framework Mode doesn't treat `.server` and `.client` file names specially. Import `"server-only"` in modules that must stay on the server, or use `vite-env-only` while you migrate. See [`.server` and `.client` Modules][server-client-modules].

## 6. Clean Up the Root Route

Remove `<Scripts />` from `app/root.tsx`. It renders nothing in RSC Framework Mode.

## 7. Adopt Server Components

Your app now runs in RSC Framework Mode. To render a route on the server, rename its `default` export to `ServerComponent`, change its props type to `Route.ServerComponentProps`, and move any part that uses hooks or event handlers into a `"use client"` module:

```diff filename=app/routes/product.tsx
-export default function Product({
+export function ServerComponent({
   loaderData,
-}: Route.ComponentProps) {
+}: Route.ServerComponentProps) {
   return (
     <>
       <h1>{loaderData.product.name}</h1>
       <AddToCart productId={loaderData.product.id} />
     </>
   );
 }
```

Route `action`s keep working. You can also add [Server Functions][server-functions] for mutations, which revalidate the page in the same request.

## 8. Move Loaders Into Server Components (Optional)

This step is optional: loaders keep working in RSC Framework Mode, and routes with and without loaders can live in the same app. Once a route has a `ServerComponent`, you can make it `async`, fetch its data directly, and remove the `loader`:

```diff filename=app/routes/product.tsx
-export async function loader({ params }: Route.LoaderArgs) {
-  return { product: await getProduct(params.id) };
-}
-
-export function ServerComponent({
-  loaderData,
-}: Route.ServerComponentProps) {
+export async function ServerComponent({
+  params,
+}: Route.ServerComponentProps) {
+  let product = await getProduct(params.id);
   return (
     <>
-      <h1>{loaderData.product.name}</h1>
-      <AddToCart productId={loaderData.product.id} />
+      <h1>{product.name}</h1>
+      <AddToCart productId={product.id} />
     </>
   );
 }
```

The component renders again each time the route revalidates, just as the loader would have run. Use [`unstable_getRequest()`][get-request] to read cookies or headers. Unlike data a loader awaits, data fetched in the component counts against the [stream timeout][stream-timeout], which defaults to 5 seconds.

Data fetched in the component only reaches what you pass it to, so keep the loader when `meta`, a `clientLoader` that calls `serverLoader()`, or a client component that calls `useLoaderData` needs it. See [Data Loading][data-loading] for when a loader is the better fit.

[server-component]: ./route-module#servercomponent
[limitations]: ./limitations
[entry-rsc]: ../../api/rsc/entry.rsc.tsx
[entry-client]: ../../api/rsc/entry.client.tsx
[router-context-provider]: ../../api/utils/RouterContextProvider
[deploying]: ./deploying
[server-client-modules]: ./route-module#server-and-client-modules
[server-functions]: ./server-functions
[get-request]: ../../api/rsc/getRequest
[data-loading]: ./data-loading#loaders
[stream-timeout]: ../../how-to/suspense#timeouts
