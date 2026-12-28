---
title: Meta Tags and SEO
---

# Meta Tags and SEO

[MODES: framework]

<br/>
<br/>

Render [`<title>`][react-title], [`<meta>`][react-meta], and [`<link>`][react-link] elements directly in your route components. React hoists them into the document `<head>`, so they can use your route's `loaderData` like the rest of the component. The route module [`meta`][meta] export is also available if you prefer to describe metadata outside the component.

## Render metadata in the route component

This route sets the title, description, Open Graph title, and canonical URL from its loader data:

```tsx filename=app/routes/product.tsx
import type { Route } from "./+types/product";

export async function loader({ params }: Route.LoaderArgs) {
  let product = await getProduct(params.productId);
  if (!product) {
    throw new Response("Not Found", { status: 404 });
  }
  return { product };
}

export default function Product({
  loaderData,
}: Route.ComponentProps) {
  let { product } = loaderData;

  return (
    <>
      <title>{`${product.name} | Example`}</title>
      <meta
        name="description"
        content={product.description}
      />
      <meta property="og:title" content={product.name} />
      <link
        rel="canonical"
        href={`https://example.com/products/${product.id}`}
      />
      <h1>{product.name}</h1>
    </>
  );
}
```

Pass `<title>` a single string. JSX such as `<title>{product.name} | Example</title>` gives it two children, and React renders an empty `<title>` on the server.

Every rendered route hoists its own elements, so a `<title>` in a parent route and another in a child route both end up in the `<head>`. Which one the browser shows depends on render order and can differ between the server render and a client navigation. Render one `<title>` per page, usually from the leaf route, rather than a default in a layout or the root route.

When a loader throws, the route's component doesn't render. To set metadata for the error page, render these elements in your [`ErrorBoundary`][error-boundary].

## Use the `meta` export

The `meta` export returns an array of descriptors that [`<Meta />`][meta-component] renders. Don't set the same tag with both approaches: the `<Meta />` output and the hoisted elements both end up in the `<head>`.

Render `<Meta />` in the root route's `<head>`, alongside `<Links />`:

```tsx filename=app/root.tsx
import { Links, Meta, Outlet, Scripts } from "react-router";

export function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}
```

The `meta` function receives the route's `loaderData`, `params`, `location`, `matches`, and `error` (see [`Route.MetaArgs`][meta-args]):

```tsx filename=app/routes/product.tsx
import type { Route } from "./+types/product";

export function meta({ loaderData }: Route.MetaArgs) {
  let { product } = loaderData;

  return [
    { title: `${product.name} | Example` },
    { name: "description", content: product.description },
    { property: "og:title", content: product.name },
  ];
}
```

If the route exports an `ErrorBoundary`, `meta` also runs when the route's loader throws. In that case `loaderData` is `undefined` and `error` holds the error, so check for it before reading your data.

Most descriptors render a `<meta>` tag. The exceptions are:

- `{ title }` renders a `<title>` tag
- `{ "script:ld+json" }` renders a `<script type="application/ld+json">` tag containing the serialized object
- `{ tagName: "link" }` renders a `<link>` tag with the remaining properties as attributes

```tsx
export function meta() {
  return [
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "React Router",
        url: "https://reactrouter.com",
      },
    },
    {
      tagName: "link",
      rel: "canonical",
      href: "https://reactrouter.com",
    },
  ];
}
```

Use `tagName: "link"` for SEO-related links such as canonical URLs. Use the [`links`][links] export for stylesheets, favicons, and preloads. `links` doesn't receive `loaderData`, so a canonical URL that depends on loader data belongs in `meta` or in the route component.

### Parent and child routes

`<Meta />` renders the descriptors from the deepest matching route that exports `meta`. They replace the descriptors of parent routes rather than merging with them. A route without a `meta` export uses its nearest parent's descriptors.

To reuse data from a parent route, read it from `matches`. Each match includes the route's `loaderData` and the `meta` descriptors it returned. Here the root route's loader returns a `siteName`:

```tsx filename=app/routes/product.tsx
export function meta({
  loaderData,
  matches,
}: Route.MetaArgs) {
  let { siteName } = matches[0].loaderData;

  return [
    { title: `${loaderData.product.name} | ${siteName}` },
    {
      name: "description",
      content: loaderData.product.description,
    },
  ];
}
```

[error-boundary]: ./error-boundary
[links]: ../start/framework/route-module#links
[meta]: ../start/framework/route-module#meta
[meta-args]: https://api.reactrouter.com/v8/interfaces/react-router.MetaArgs.html
[meta-component]: ../api/components/Meta
[react-link]: https://react.dev/reference/react-dom/components/link
[react-meta]: https://react.dev/reference/react-dom/components/meta
[react-title]: https://react.dev/reference/react-dom/components/title
