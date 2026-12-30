---
title: Data Loading
order: 3
unstable: true
---

# Data Loading

[MODES: rsc]

<docs-warning>React Server Components support is experimental and subject to breaking changes in minor/patch releases. Please use with caution and pay **very** close attention to release notes for relevant changes.</docs-warning>

## Introduction

In RSC Framework Mode you can load data in a route `loader`, as in [Framework Mode][framework-data-loading], or directly in a server component.

## Loaders

Loaders run on the server before any route component renders, in parallel for all matched routes. Their data is passed to `ServerComponent` and the client `default` component as `loaderData`, and is available to client components through [`useLoaderData`][use-loader-data]:

```tsx filename=app/routes/product.tsx
import { data } from "react-router";
import type { Route } from "./+types/product";
import { getProduct } from "../models/product";

export async function loader({ params }: Route.LoaderArgs) {
  let product = await getProduct(params.id);
  if (!product) {
    throw data("Product not found", { status: 404 });
  }
  return { product };
}

export function ServerComponent({
  loaderData,
}: Route.ServerComponentProps) {
  return <h1>{loaderData.product.name}</h1>;
}
```

Use a loader when the data decides the response: a `404` status, a [redirect][redirects], [headers][headers], or an auth check. Loaders also run in parallel, while data fetched in nested server components is fetched as each one renders.

## Fetching in Server Components

Server components can be `async` and fetch their own data. Use [`unstable_getRequest()`][get-request] to read the request, since server components don't receive one:

```tsx filename=app/routes/account.tsx
import { unstable_getRequest as getRequest } from "react-router";
import { getUser } from "../auth";

export async function ServerComponent() {
  let user = await getUser(getRequest());
  return <h1>Hello, {user ? user.name : "stranger"}</h1>;
}
```

Middleware has already run when server components render, so values that middleware stores in [`AsyncLocalStorage`][async-local-storage] are available to them.

A server component renders again whenever its route revalidates, for example after an action or a [Server Function][server-functions] call.

## Returning Elements From Loaders

Loaders and actions can return React elements along with other data. The elements render on the server, so this works with client `default` components too:

```tsx filename=app/routes/message.tsx
import type { Route } from "./+types/message";

export async function loader() {
  return {
    message: "Message from the server!",
    element: <p>Element from the server!</p>,
  };
}

export default function Message({
  loaderData,
}: Route.ComponentProps) {
  return (
    <>
      <h1>{loaderData.message}</h1>
      {loaderData.element}
    </>
  );
}
```

Elements that need hooks or event handlers must come from a [client module][use-client]. This makes it possible to adopt server rendering one piece at a time in routes that are still client components.

## Streaming

Streaming works as in Framework Mode: return a promise from a loader without awaiting it, and render it with [`<Await>`][await] inside `<Suspense>`. See [Streaming with Suspense][streaming] for the basics. What's different in RSC Framework Mode is that you can stream from server components:

```tsx filename=app/routes/product.tsx
import { Suspense } from "react";
import { Await } from "react-router";
import type { Route } from "./+types/product";
import { getProduct, getReviews } from "../models/product";
import { Reviews } from "../components/reviews";

export async function loader({ params }: Route.LoaderArgs) {
  return {
    product: await getProduct(params.id),
    reviews: getReviews(params.id), // not awaited
  };
}

export function ServerComponent({
  loaderData,
}: Route.ServerComponentProps) {
  return (
    <>
      <h1>{loaderData.product.name}</h1>
      <Suspense fallback={<p>Loading reviews...</p>}>
        <Await
          resolve={loaderData.reviews}
          errorElement={<p>Couldn't load reviews</p>}
        >
          {(reviews) => <Reviews reviews={reviews} />}
        </Await>
      </Suspense>
    </>
  );
}
```

- In a server component, `<Await>` waits for the promise on the server and streams the rendered result in place of the fallback. Its `children` function runs on the server.
- An `async` server component inside `<Suspense>` streams the same way, without a loader promise.
- Anything still pending when the [stream timeout][stream-timeout] passes fails. An `<Await>` in a client component renders its `errorElement`, but a pending server component, including an `<Await>` rendered in one, throws to the nearest error boundary.
- A redirect or `Response` thrown inside a `<Suspense>` boundary after the first part of the HTML has been sent can't change the response's status or headers. See [Errors and Redirects][redirects-during-streaming].

## Client Data Loading

`clientLoader`, `serverLoader()`, `clientLoader.hydrate`, and `HydrateFallback` work as in [Framework Mode][framework-client-data]. A `clientLoader` is a client export, so it runs in the browser and its code is sent there.

[framework-data-loading]: ../framework/data-loading
[framework-client-data]: ../framework/data-loading#client-data-loading
[use-loader-data]: ../../api/hooks/useLoaderData
[redirects]: ./error-handling#redirects
[redirects-during-streaming]: ./error-handling#redirects-during-streaming
[headers]: ../../how-to/headers
[get-request]: ../../api/rsc/getRequest
[async-local-storage]: ../../how-to/middleware
[server-functions]: ./server-functions
[use-client]: https://react.dev/reference/rsc/use-client
[await]: ../../api/components/Await
[streaming]: ../../how-to/suspense
[stream-timeout]: ../../how-to/suspense#timeouts
