---
title: Server Functions
order: 4
unstable: true
---

# Server Functions

[MODES: rsc]

<docs-warning>React Server Components support is experimental and subject to breaking changes in minor/patch releases. Please use with caution and pay **very** close attention to release notes for relevant changes.</docs-warning>

## Introduction

[Server Functions][react-server-functions] are async functions marked with [`"use server"`][use-server] that the browser can call. After a Server Function runs, React Router revalidates the page and sends the updated UI in the same response, so you don't need to invalidate any caches.

Route [actions][framework-actions] still work in RSC Framework Mode, and you can use both. See [Server Functions and Route Actions](#server-functions-and-route-actions) for how they differ.

<docs-warning>

Treat every Server Function as a public endpoint. The client controls both the
Server Function identifier and request URL, so do not rely on route middleware
for authentication or authorization (see [Middleware](#middleware)). Server
Functions must perform their own access control and input validation; use a
route `action` when access control should be middleware-driven.

</docs-warning>

## Defining Server Functions

Put Server Functions in a module that starts with `"use server"`. Every export becomes a Server Function:

```tsx filename=app/routes/favorites/actions.ts
"use server";

import { unstable_getRequest as getRequest } from "react-router";
import { requireUser } from "../../auth";
import {
  addFavorite,
  removeFavorite,
} from "../../models/favorites";

export async function updateFavorite(formData: FormData) {
  let user = await requireUser(getRequest());
  let movieId = Number(formData.get("id"));
  let intent = formData.get("intent");

  if (
    !Number.isSafeInteger(movieId) ||
    movieId <= 0 ||
    (intent !== "add" && intent !== "remove")
  ) {
    throw new Error("Invalid form submission");
  }

  if (intent === "add") {
    await addFavorite(user.id, movieId);
  } else {
    await removeFavorite(user.id, movieId);
  }
}
```

Server Functions don't receive a `request`, so use [`unstable_getRequest()`][get-request] to read cookies or headers.

You can also define a Server Function inside a server component by putting `"use server"` at the top of its body.

## Calling Server Functions

Pass a Server Function to a `<form action>`. Forms rendered by server components work before JavaScript loads:

```tsx filename=app/routes/favorites/favorite-form.tsx
import { updateFavorite } from "./actions";
import { isFavorite } from "../../models/favorites";

export async function FavoriteForm({
  movieId,
}: {
  movieId: number;
}) {
  let isFav = await isFavorite(movieId);
  return (
    <form action={updateFavorite}>
      <input type="hidden" name="id" value={movieId} />
      <input
        type="hidden"
        name="intent"
        value={isFav ? "remove" : "add"}
      />
      <button>{isFav ? "Remove" : "Add"} favorite</button>
    </form>
  );
}
```

In client components, import the Server Function and pass it to a `<form action>`, to [`useActionState`][use-action-state] to get its return value and pending state, or call it directly:

```tsx filename=app/routes/newsletter/form.tsx
"use client";

import { useActionState } from "react";
import { subscribe } from "./actions";

export function NewsletterForm() {
  let [state, action, pending] = useActionState(
    subscribe,
    null,
  );
  return (
    <form action={action}>
      <input type="email" name="email" />
      <button disabled={pending}>Subscribe</button>
      {state?.error ? <p>{state.error}</p> : null}
    </form>
  );
}
```

With `useActionState`, the function receives the previous state first and the `FormData` second:

```tsx filename=app/routes/newsletter/actions.ts
"use server";

import { unstable_responseStatus as responseStatus } from "react-router";

export async function subscribe(
  previousState: { error: string } | null,
  formData: FormData,
) {
  let email = formData.get("email");
  if (typeof email !== "string" || !email.includes("@")) {
    responseStatus(400);
    return { error: "Enter a valid email" };
  }
  // ...
  return null;
}
```

Before JavaScript loads, submitting the form reloads the page with the result, and `useActionState` receives the returned state.

React Router's [`useNavigation`][use-navigation] doesn't track Server Function calls. Use the pending state from `useActionState` or [`useTransition`][use-transition] instead.

## Revalidation

Calling a Server Function sends a `POST` to the current URL. In the same request, React Router runs the matched loaders and renders the route's server components, so the Server Function's result and the updated UI come back in a single response. This is often called a single-flight mutation.

Every matched loader runs again, because route [`shouldRevalidate`][should-revalidate] functions don't apply to this revalidation. When the Server Function redirects, React Router skips the revalidation and navigates to the new location, which takes a second request.

### Skipping Revalidation

When a Server Function doesn't change anything the page displays, add a hidden `$SKIP_REVALIDATION` field to the form. React Router then calls the function without running loaders or re-rendering the route, and only its return value comes back:

```tsx
<form action={action}>
  <input type="hidden" name="$SKIP_REVALIDATION" />
  {/* ... */}
</form>
```

React Router looks for the field in the `FormData` the function receives, which covers functions passed directly to `<form action>` and actions from `useActionState`. Arguments bound with `.bind()` can shift the `FormData` out of the position React Router checks, in which case the field is ignored. Submissions made before JavaScript loads always revalidate.

## Server Functions and Route Actions

A route `action` submitted with [`<Form>`][form] or a [fetcher][use-fetcher] takes two requests: one runs the action, and a second revalidates the page. A Server Function takes one, as described in [Revalidation](#revalidation).

Use a route `action` instead when:

- Route middleware should guard the mutation (see [Middleware](#middleware))
- You need `shouldRevalidate` to choose which loaders run afterward
- You want [`useNavigation`][use-navigation] or `fetcher.state` to track the pending state

## Middleware

React Router matches the URL of a Server Function call and runs the server `middleware` of the matched routes, from the root route to the leaf route, and calls the Server Function where the route handlers would run, inside the leaf route's `next()`. Middleware runs so that the re-render gets the same `context`, headers, and cookies as any other request for the page.

Because the Server Function runs inside that middleware chain, values middleware provides through [`AsyncLocalStorage`][async-local-storage] before calling `next()` are available to it too. `clientMiddleware` doesn't run for Server Function calls.

When middleware returns or throws before calling `next()`, or the URL matches no route, React Router responds without calling the Server Function, just as it would skip a route `action`. This doesn't make middleware an access control check for Server Functions: the caller chooses the URL, so they can pick one whose middleware doesn't apply.

## Response Headers and Status

Server Functions don't return a `Response`, so use [`unstable_responseHeaders()`][response-headers] to set headers such as cookies, and [`unstable_responseStatus()`][response-status] to set the status. They apply to the response that carries the updated UI:

```tsx
"use server";

import { unstable_responseHeaders as responseHeaders } from "react-router";
import { themeCookie } from "./cookies";

export async function setTheme(formData: FormData) {
  let theme = String(formData.get("theme"));
  responseHeaders().append(
    "Set-Cookie",
    await themeCookie.serialize(theme),
  );
}
```

## Redirects

Throw a [`redirect`][redirect] from a Server Function to navigate after it runs:

```tsx
"use server";

import { redirect } from "react-router";
import { db } from "../../db";

export async function createProject(formData: FormData) {
  let project = await db.projects.create(/* ... */);
  throw redirect(`/projects/${project.id}`);
}
```

Inside a Server Function, calling `redirect()`, `redirectDocument()`, or `replace()` without throwing also redirects. The function keeps running and its return value is still sent to the client. External URLs and `redirectDocument()` load a new document.

## Errors

When a Server Function throws, React Router reports the error to the server's `onError` handler, which logs it by default. On the client, the call's promise rejects, so the error goes to your code when you call the function directly, or to the route's error boundary when it's a form action. In production, React replaces the error with a generic one, so don't rely on its message on the client. Return a value instead for errors the user should see, as in the `useActionState` example above.

[react-server-functions]: https://react.dev/reference/rsc/server-functions
[use-server]: https://react.dev/reference/rsc/use-server
[framework-actions]: ../framework/actions
[get-request]: ../../api/rsc/getRequest
[use-action-state]: https://react.dev/reference/react/useActionState
[use-navigation]: ../../api/hooks/useNavigation
[should-revalidate]: ../framework/route-module#shouldrevalidate
[form]: ../../api/components/Form
[use-fetcher]: ../../api/hooks/useFetcher
[use-transition]: https://react.dev/reference/react/useTransition
[async-local-storage]: https://nodejs.org/api/async_context.html#class-asynclocalstorage
[response-headers]: ../../api/rsc/responseHeaders
[response-status]: ../../api/rsc/responseStatus
[redirect]: ../../api/utils/redirect
