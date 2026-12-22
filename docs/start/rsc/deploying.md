---
title: Deploying
order: 7
unstable: true
---

# Deploying

[MODES: rsc]

<docs-warning>React Server Components support is experimental and subject to breaking changes in minor/patch releases. Please use with caution and pay **very** close attention to release notes for relevant changes.</docs-warning>

## Build Output

`react-router build` writes:

- `build/client`: static assets, plus any [pre-rendered][rendering] pages
- `build/server/index.js`: the server build

The server build's `default` export has a `fetch(request, requestContext?)` method that handles document, data, and resource requests and returns a `Response`. `requestContext`, when passed, must be a [`RouterContextProvider`][router-context-provider], and becomes the `context` of your loaders, actions, and middleware.

The `createRequestHandler` functions in `@react-router/node`, `@react-router/express`, and `@react-router/cloudflare` expect a non-RSC server build and don't work with this output.

## `react-router-serve`

The [RSC Framework Mode template][template] serves the build with [`@react-router/serve`][react-router-serve], which detects the RSC build and serves the static assets in `build/client`:

```shellscript
react-router-serve ./build/server/index.js
```

`react-router-serve` doesn't compress RSC responses.

## Custom Node.js Server

To use your own server, convert `fetch` into a [Node.js request listener][node-request-listener] with `createRequestListener` from [`@remix-run/node-fetch-server`][node-fetch-server]. For example, with [Express][express]:

```tsx filename=server.js
import { createRequestListener } from "@remix-run/node-fetch-server";
import express from "express";
import build from "./build/server/index.js";

const app = express();

app.use(
  "/assets",
  express.static("build/client/assets", {
    immutable: true,
    maxAge: "1y",
  }),
);
app.use(express.static("build/client"));
app.use(createRequestListener(build.fetch));
app.listen(3000);
```

To pass values from your server to loaders, actions, and middleware, create a `RouterContextProvider` per request and call `build.fetch(request, context)` yourself.

## Other Runtimes

`build.fetch` uses web APIs such as `Request`, `Response`, and `react-dom/server.edge`, plus [`AsyncLocalStorage`][async-local-storage] from `node:async_hooks`. Runtimes that provide these can serve it. There's no official template or test for runtimes other than Node.js yet.

## Deploying New Versions

React Router compares the client build of each browser tab with the server's. When a navigation or Server Function call reaches a server running a newer build, React Router reloads the page with a full document request, instead of mixing code from two builds. The version is derived from the client build automatically. If you customize `entry.rsc`, keep passing `clientVersion` to `matchRSCServerRequest`.

## Custom Entry Files

To customize the server or client entries, for example to add a [Content Security Policy][csp] nonce or to report errors, see [`entry.rsc.tsx`][entry-rsc], [`entry.ssr.tsx`][entry-ssr], and [`entry.client.tsx`][entry-client].

[rendering]: ./rendering
[router-context-provider]: ../../api/utils/RouterContextProvider
[template]: https://github.com/remix-run/react-router-templates/tree/main/unstable_rsc-framework-mode
[react-router-serve]: ../../api/other-api/serve
[node-request-listener]: https://nodejs.org/api/http.html#httpcreateserveroptions-requestlistener
[node-fetch-server]: https://www.npmjs.com/package/@remix-run/node-fetch-server
[express]: https://expressjs.com/
[async-local-storage]: https://nodejs.org/api/async_context.html#class-asynclocalstorage
[csp]: ../../how-to/security
[entry-rsc]: ../../api/rsc/entry.rsc.tsx
[entry-ssr]: ../../api/rsc/entry.ssr.tsx
[entry-client]: ../../api/rsc/entry.client.tsx
