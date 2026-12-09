---
title: Future Changes
order: 1
---

# Future Changes

We try our best to keep major version upgrades simple and boring through the use of opt-in APIs and [Future Flags][api-development-strategy]. Future flags are used to gate breaking changes that don't otherwise have a good call-site opt-in strategy. By adopting all opt-in APIs and future flags, you should be able to upgrade to the next major version of React Router with minimal changes.

We plan to ship new major versions roughly once a year as described in our [Open Governance Model][governance], so this guide will continue to track future changes you can adopt ahead of the next major release. v9 is currently estimated for mid-2027 when Node 22 reaches EOL.

We highly recommend you make a commit after each step and ship it instead of doing everything all at once. Most flags can be adopted in any order, with exceptions noted below.

<docs-info>This is an evolving document that will be updated throughout the duration of v8</docs-info>

## Minimum Versions

[MODES: framework, data, declarative]

React Router v9 will require the following minimum versions (as of now). You can prepare for the upgrade by updating them while still on v8:

- `node@24+`

## Update to latest v8.x

Before adopting any future flags or call-site opt-in changes, you should update to the latest minor version of v8.x to make sure you have access to the latest flags. You may see a number of deprecation warnings as you upgrade, which we'll cover below.

👉 Update to latest v8

```sh
npm install react-router@8 @react-router/{dev,node,etc.}@8
```

## Future Flags

_No future flags yet_

## Other Planned Breaking Changes

_No known planned breaking changes yet_

## Unstable Future Flags (Optional)

We document some [unstable] flags here as a reference for folks contributing to the project via beta testing, but they are not generally recommended for production use and may have breaking changes in patch or minor releases - adopt with caution!

### `future.unstable_enableNodeReadableStream`

[MODES: framework]

**Background**

Now that the Web Streams API is [stable](https://nodejs.org/docs/latest-v22.x/api/webstreams.html) in Node 22+, it's viable for React Router to use React's [`renderToReadableStream`](https://react.dev/reference/react-dom/server/renderToReadableStream) in the server entry.

When no `entry.server.tsx` file is present, React Router defaults to [`renderToPipeableStream`](https://react.dev/reference/react-dom/server/renderToPipeableStream) when a Node runtime is detected, and `renderToReadableStream` otherwise.

With this flag enabled, React Router will default to `renderToReadableStream` on all runtimes, including Node. You can continue to use `renderToPipeableStream` via a custom `entry.server.tsx` file if needed.

<docs-info>Enabling this flag might even provide slight performance gains because we are already using Web Streams internally, so this flag removes some unnecessary transforms between Web and Node streams.</docs-info>

👉 **Enable the Flag**

```ts filename=react-router.config.ts
import type { Config } from "@react-router/dev/config";

export default {
  future: {
    unstable_enableNodeReadableStream: true,
  },
} satisfies Config;
```

**Update your Code**

No code changes are required. If your app has a custom `entry.server.tsx`, this flag will not change your runtime behavior.

### `future.unstable_optimizeDeps`

[MODES: framework]

**Background**

This flag lets React Router provide Vite's dependency optimizer with the client entry file and route module files. This can improve dependency optimization in development, but the behavior is still experimental.

👉 **Enable the Flag**

```ts filename=react-router.config.ts
import type { Config } from "@react-router/dev/config";

export default {
  future: {
    unstable_optimizeDeps: true,
  },
} satisfies Config;
```

**Update your Code**

No code changes are required. If you run into dependency optimization issues after enabling this flag, remove the flag and restart the dev server.

### `future.unstable_routePatternMatching`

[MODES: data]

**Background**

This flag opts Data Routers into a new (and vastly more efficient) route matcher
powered by [`@remix-run/route-pattern`](https://github.com/remix-run/remix/tree/main/packages/route-pattern).
It supports the existing React Router path syntax and matching behavior, but may
rank _slightly_ differently in some cases - please read the section below on
potential ranking differences.

👉 **Preload the Matcher and Enable the Flag**

```ts
import { createBrowserRouter } from "react-router";
import { unstable_preloadRoutePattern } from "react-router/route-pattern";

unstable_preloadRoutePattern();

const router = createBrowserRouter(routes, {
  future: {
    unstable_routePatternMatching: true,
  },
});
```

The `react-router/route-pattern` sub-export statically imports the new matcher
implementation. Tree-shaking bundlers remove it from applications that do not
use the preload function. You must call the function before creating a router
with the flag enabled - router creation will throw if the matcher has not been
initialized. Initialization is synchronous, and repeated calls are safe.

**Update your Code**

No route configuration changes are required, but you should review any routes with
overlapping patterns to ensure the new ranking behavior selects the intended route.
The new implementation matches by positional specificity instead of aggregate
segment scores. This means a route with a longer static prefix can rank above a
route with more dynamic segments.

For example, both of these routes match `/products/one/two/three`:

```ts
const routes = [
  { path: "/products/*", id: "products" },
  {
    path: "/:first/:second/:third/:fourth",
    id: "segments",
  },
];
```

The legacy matcher selects `segments` based on its aggregate segment score. The
new matcher selects `products` because its static `products` segment is more
specific than the dynamic `:first` segment in the same position.

Optional segments follow the same rule. Each combination of present and omitted
optional segments is ranked like a separate path, and leaving out an optional
segment moves the segments after it to an earlier position. Both of these
combinations of `/:lang?/docs?/:page?` match `/docs/docs`:

```ts
const routes = [
  { path: "/:lang?/docs?/:page?", id: "docs" },
];
```

The legacy matcher scores `/:lang/docs` and `/docs/:page` the same and fills
the earlier segment, `{ lang: "docs" }`. The new matcher selects `/docs/:page`
because its static `docs` segment comes first, `{ page: "docs" }`.

When matches are equally specific, the new matcher breaks the tie like the
legacy matcher's rules. An earlier sibling route goes before a later one, even
when the later one would fill an optional segment of their parent: `:p?` with
children `:a/:b` and `:c` matches `/x/y` with `{ a: "x", b: "y" }`. Otherwise
it fills earlier optional segments first and prefers children over their
parents.

These rules can contradict each other when equally specific matches end at
different depths below an optional parent, such as a pathless layout's child
next to two sibling routes:

```ts
const routes = [
  {
    path: ":p?",
    children: [
      { children: [{ path: ":d/:e" }] },
      { path: ":a/:b" },
      { path: ":c" },
    ],
  },
];
```

All three children match `/x/y` equally: `:a/:b` goes before its later sibling
`:c`, `:c` goes before `:d/:e` because it fills `:p`, and `:d/:e` goes before
`:a/:b` because its layout is declared first. The legacy matcher's choice then
depends on the order in which it sorts its routes, and it matches `:a/:b`. The
new matcher takes the first match that no other tied match goes before, and
when there is none, the one that fills earlier optional segments first, so it
matches `:c` with `{ p: "x", c: "y" }`. The same happens without a layout, with a nested
child in its place: `:p?` with children `:d` (with a child `:e/:f`), `:a/:b/:c`
and `:u?/:v` matches `/x/y/z` with `:u?/:v` instead of `:a/:b/:c`.

If you use `patchRoutesOnNavigation`, the most specific partial match may be in
a different branch than the route you're looking for, such as `/acme` for
`/acme/projects/website/issues` alongside `/:org/projects/:project`. When the
routes you patch for one partial match don't match the URL, or only match it
with a dynamic or catch-all (`*`) route that another partially matching branch
could still beat, the router calls `patchRoutesOnNavigation` again with the
next partially matching branch. It passes each branch at most once.

A few unusual pathnames also match differently:

- A backslash (`%5C`) is always part of a segment. The legacy matcher collapses
  a backslash next to a slash when it joins parent and child paths, which can
  hand part of the pathname to two routes (`/%5C/x` matches `:p` with a `:q/x`
  child, with both params set to `\`). The new matcher doesn't match these.
- Under a URL with an empty segment (`//`) or a backslash where a layout's
  index route can't match, the legacy matcher matches the layout alone. The new
  matcher doesn't.
- A splat matches encoded line breaks (`/files/a%0Ab` for `files/*`). The
  legacy matcher's splat stops at them.
- A pathname with an unpaired UTF-16 surrogate, which is only possible when you
  pass a string to the router yourself, doesn't match.

Once you enable this flag, use the `router.match()` when you need to match a
location (this is currently marked private and will become stable at the same
time this flag stabilizes). Standalone matching APIs such as `matchRoutes`,
`matchPath`, and `useMatch` continue to use the legacy matcher and may return
different matches than the router.

Case-sensitive routes are not currently supported with this flag.

[api-development-strategy]: ../community/api-development-strategy
[governance]: https://github.com/remix-run/react-router/blob/main/GOVERNANCE.md#design-goals
[unstable]: ../community/api-development-strategy#unstable-flags
