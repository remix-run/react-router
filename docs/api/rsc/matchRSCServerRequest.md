---
title: matchRSCServerRequest
unstable: true
---

# unstable_matchRSCServerRequest

<!--
⚠️ ⚠️ IMPORTANT ⚠️ ⚠️ 

Thank you for helping improve our documentation!

This file is auto-generated from the JSDoc comments in the source
code, so please edit the JSDoc comments in the file below and this
file will be re-generated once those changes are merged.

https://github.com/remix-run/react-router/blob/main/packages/react-router/lib/rsc/server.rsc.ts
-->

[MODES: data]

<docs-warning>This API is experimental and subject to breaking changes in 
minor/patch releases. Please use with caution and pay **very** close attention 
to release notes for relevant changes.</docs-warning>

## Summary

[Reference Documentation ↗](https://api.reactrouter.com/v8/variables/react-router.unstable_matchRSCServerRequest.html)

Matches the given routes to a [`Request`](https://developer.mozilla.org/en-US/docs/Web/API/Request)
and returns an [RSC](https://react.dev/reference/rsc/server-components)
[`Response`](https://developer.mozilla.org/en-US/docs/Web/API/Response)
encoding an [`unstable_RSCPayload`](https://api.reactrouter.com/v8/types/react-router.unstable_RSCPayload.html) for consumption by an [RSC](https://react.dev/reference/rsc/server-components)
enabled client router.

Treat every React Server Function as a public endpoint. Server Functions are
not inherently associated with a route. Any route middleware that runs is
selected from the URL used to call a Server Function, but the client controls
both the Server Function identifier and the URL. Perform all access control
checks within each Server Function, or use a route action for
middleware-driven access control.

```tsx
import {
  createTemporaryReferenceSet,
  decodeAction,
  decodeReply,
  loadServerAction,
  renderToReadableStream,
} from "@vitejs/plugin-rsc/rsc";
import { unstable_matchRSCServerRequest as matchRSCServerRequest } from "react-router";

matchRSCServerRequest({
  createTemporaryReferenceSet,
  decodeAction,
  decodeFormState,
  decodeReply,
  loadServerAction,
  request,
  routes: routes(),
  generateResponse(match, options) {
    return new Response(
      renderToReadableStream(match.payload, options),
      {
        status: match.statusCode,
        headers: match.headers,
      }
    );
  },
});
```

## Signature

```tsx
async function matchRSCServerRequest({
  allowedActionOrigins,
  createTemporaryReferenceSet,
  basename,
  decodeReply,
  requestContext,
  routeDiscovery,
  loadServerAction,
  decodeAction,
  decodeFormState,
  clientVersion,
  onError,
  request,
  routes,
  streamTimeout = DEFAULT_STREAM_TIMEOUT,
  generateResponse: encodeResponse,
}: {
  allowedActionOrigins?: string[];
  createTemporaryReferenceSet: () => unknown;
  basename?: string;
  decodeReply?: DecodeReplyFunction;
  decodeAction?: DecodeActionFunction;
  decodeFormState?: DecodeFormStateFunction;
  requestContext?: RouterContextProvider;
  loadServerAction?: LoadServerActionFunction;
  clientVersion?: string;
  onError?: (error: unknown) => void;
  request: Request;
  routes: RSCRouteConfigEntry[];
  routeDiscovery?: RouteDiscovery;
  streamTimeout?: number;
  generateResponse: (
    match: RSCMatch,
    {
      onError,
      signal,
      temporaryReferences,
    }: {
      onError(error: unknown): string | undefined;
      signal: AbortSignal;
      temporaryReferences: unknown;
    },
  ) => Response;
}): Promise<Response>
```

## Params

### opts.allowedActionOrigins

Origin patterns that are allowed to execute actions.

### opts.basename

The basename to use when matching the request.

### opts.createTemporaryReferenceSet

A function that returns a temporary reference set for the request, used to track temporary references in the [RSC](https://react.dev/reference/rsc/server-components)
stream.

### opts.decodeAction

Your `react-server-dom-xyz/server`'s `decodeAction` function, responsible for loading a server action.

### opts.decodeFormState

A function responsible for decoding form state for progressively enhanceable forms with React's [`useActionState`](https://react.dev/reference/react/useActionState)
using your `react-server-dom-xyz/server`'s `decodeFormState`.

### opts.decodeReply

Your `react-server-dom-xyz/server`'s `decodeReply` function, used to decode the server function's arguments and bind them to the
implementation for invocation by the router.

### opts.generateResponse

A function responsible for using your `renderToReadableStream` to generate a [`Response`](https://developer.mozilla.org/en-US/docs/Web/API/Response)
encoding the [`unstable_RSCPayload`](https://api.reactrouter.com/v8/types/react-router.unstable_RSCPayload.html). Pass its `options` (`onError`,
`signal`, and `temporaryReferences`) through to `renderToReadableStream` so
`streamTimeout` and request aborts take effect.

### opts.loadServerAction

Your `react-server-dom-xyz/server`'s `loadServerAction` function, used to load a server action by ID.

### opts.clientVersion

A version derived from the client build output used to detect stale clients during lazy route discovery.

### opts.onError

An optional error handler that will be called with any errors that occur during the request processing. Defaults to logging errors
with `console.error` unless the request was aborted.

### opts.request

The [`Request`](https://developer.mozilla.org/en-US/docs/Web/API/Request) to match against.

### opts.requestContext

An instance of [`RouterContextProvider`](../utils/RouterContextProvider) that should be created per request, to be passed to [`action`](../../start/data/route-object#action)s,
[`loader`](../../start/data/route-object#loader)s and [middleware](../../how-to/middleware).

### opts.routeDiscovery

The route discovery configuration, used to determine how the router should discover new routes during navigations. Defaults to
`{ mode: "lazy" }`, which requests route manifests from URLs ending in
`.manifest`. Set `manifestPath` to a root-relative pathname (i.e.,
`"/__manifest"`) to request them from that path, prefixed with the `basename`,
instead. URLs ending in `.manifest` then match your routes like any other URL.

### opts.routes

Your [route definitions](https://api.reactrouter.com/v8/types/react-router.unstable_RSCRouteConfigEntry.html).

### opts.streamTimeout

The number of milliseconds to wait for the [RSC](https://react.dev/reference/rsc/server-components) stream to finish
once `generateResponse` is called. This covers the entire RSC render —
including async Server Components and any other pending promises in the
render, not only promises returned from a `loader` or `action`. When it
elapses, the `signal` passed to `generateResponse` aborts and pending work
rejects with a `"Server Timeout"` error. An `<Await>` in a Client Component
renders its `errorElement`, while a pending Server Component, including an
`<Await>` rendered in one, throws to the nearest error boundary. The timeout
is not reported to `onError`. Defaults to `5000`.

## Returns

A [`Response`](https://developer.mozilla.org/en-US/docs/Web/API/Response)
that contains the [RSC](https://react.dev/reference/rsc/server-components)
data for hydration.

