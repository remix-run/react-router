---
title: Errors and Redirects
order: 5
unstable: true
---

# Errors and Redirects

[MODES: rsc]

<docs-warning>React Server Components support is experimental and subject to breaking changes in minor/patch releases. Please use with caution and pay **very** close attention to release notes for relevant changes.</docs-warning>

## Error Boundaries

As in [Framework Mode][error-boundary], an error thrown by a loader, action, middleware, or component renders the nearest route error boundary. A route can export a client `ErrorBoundary` or a `ServerErrorBoundary`.

A client `ErrorBoundary` receives every error: errors from loaders, actions, and middleware, errors thrown while rendering server or client components, and errors from Server Functions called through a form. Read the error from the `error` prop or [`useRouteError`][use-route-error]:

```tsx filename=app/routes/product.tsx
import { isRouteErrorResponse } from "react-router";
import type { Route } from "./+types/product";

export function ErrorBoundary({
  error,
}: Route.ErrorBoundaryProps) {
  if (isRouteErrorResponse(error)) {
    return (
      <h1>
        {error.status} {error.statusText}
      </h1>
    );
  }
  return <h1>Something went wrong</h1>;
}
```

A `ServerErrorBoundary` renders on the server, so its code isn't sent to the browser. React Router renders it before the route's components, so its `error` prop is only set for errors thrown by loaders, actions, and middleware. When a component throws while rendering, the `ServerErrorBoundary` still renders, with `error` set to `undefined`:

```tsx filename=app/routes/product.tsx
import { isRouteErrorResponse } from "react-router";
import type { Route } from "./+types/product";

export function ServerErrorBoundary({
  error,
}: Route.ServerErrorBoundaryProps) {
  if (isRouteErrorResponse(error) && error.status === 404) {
    return <h1>Product not found</h1>;
  }
  return <h1>Something went wrong</h1>;
}
```

If no route has an error boundary, React Router renders a default one at the root.

## Throwing Responses

Throw [`data()`][data] or a `Response` with an error status to render the error boundary with that status, for example a `404`. You can throw them from loaders, actions, middleware, and server components:

```tsx
import { data } from "react-router";

export async function ServerComponent({
  params,
}: Route.ServerComponentProps) {
  let product = await getProduct(params.id);
  if (!product) {
    throw data("Product not found", { status: 404 });
  }
  return <h1>{product.name}</h1>;
}
```

`isRouteErrorResponse(error)` is `true` for these errors. A thrown `data()` keeps its status and data. A `Response` thrown while rendering keeps its status and status text, but not its body.

The status of the HTML document is set before streaming starts, so a response thrown inside a `<Suspense>` boundary that has already streamed its fallback renders the error boundary without changing the status.

## Sanitized Errors

In production builds, errors that aren't thrown responses reach the browser without their message or stack:

- A client `ErrorBoundary` receives an error with React's generic message, which starts with "An error occurred in the Server Components render".
- A `ServerErrorBoundary` receives `new Error("Unexpected Server Error")`.

Thrown `data()` and `Response` errors aren't sanitized, so don't put sensitive details in them. In development, errors keep their message and stack.

## Logging Errors

React Router passes server errors to the `onError` option of [`unstable_matchRSCServerRequest`][match-rsc-server-request], which logs them with `console.error` by default. That includes errors from loaders, actions, middleware, resource routes, and Server Functions, errors thrown while rendering server components, and streamed loader promises that reject, even when an `<Await errorElement>` renders them. Errors from aborted requests and the [stream timeout][stream-timeout] aren't logged.

To send errors to a reporting service, run `react-router reveal entry.rsc` and pass your own `onError`:

```tsx filename=app/entry.rsc.tsx lines=[3]
export function fetchServer(request: Request) {
  return matchRSCServerRequest({
    onError(error) {
      reportError(error);
    },
    // ...the rest of the revealed options
  });
}
```

See [Custom Entry Files][entry-rsc] for the rest of the file.

## Redirects

Return or throw [`redirect`][redirect] from loaders, actions, and middleware as in Framework Mode. Server Functions can redirect too, see [Server Functions][server-function-redirects].

On a document request, a redirect becomes an HTTP redirect. On a client navigation, React Router navigates to the new location. External URLs and [`redirectDocument`][redirect-document] load a new document.

Server components can also throw `redirect()` while rendering:

```tsx
import {
  redirect,
  unstable_getRequest as getRequest,
} from "react-router";

export async function ServerComponent() {
  let user = await getUser(getRequest());
  if (!user) {
    throw redirect("/login");
  }
  return <Dashboard user={user} />;
}
```

Prefer redirecting from a loader or middleware when you can, since they run before anything renders.

### Redirects During Streaming

A redirect thrown inside a `<Suspense>` boundary may happen after React has sent the document's status and headers. When that happens, React Router can't send an HTTP redirect. Instead, the response keeps its status and ends with a `<meta http-equiv="refresh">` tag pointing at the new location, and once the page has hydrated, React Router navigates there on the client.

React Router rejects redirect locations with unsupported protocols, such as `javascript:`.

[error-boundary]: ../../how-to/error-boundary
[use-route-error]: ../../api/hooks/useRouteError
[data]: ../../api/utils/data
[match-rsc-server-request]: ../../api/rsc/matchRSCServerRequest
[entry-rsc]: ../../api/rsc/entry.rsc.tsx
[redirect]: ../../api/utils/redirect
[redirect-document]: ../../api/utils/redirectDocument
[server-function-redirects]: ./server-functions#redirects
[stream-timeout]: ../../how-to/suspense#timeouts
