---
title: entry.rsc.tsx
unstable: true
---

# entry.rsc.tsx

[MODES: rsc]

<docs-warning>React Server Components support is experimental and subject to breaking changes in minor/patch releases. Please use with caution and pay **very** close attention to release notes for relevant changes.</docs-warning>

## Summary

<docs-info>
This file is optional
</docs-info>

The server entry for React's server environment in RSC Framework Mode. It matches the request to your routes with [`unstable_matchRSCServerRequest`][match-rsc-server-request], encodes the result as an RSC payload, and passes it to [`entry.ssr.tsx`][entry-ssr] to render HTML for document requests.

Its `default` export becomes the `default` export of the server build, so it must be an object with a `fetch(request, requestContext?)` method that returns a `Response`.

## Generating `entry.rsc.tsx`

Reveal the default file with:

```shellscript nonumber
npx react-router reveal entry.rsc
```

It looks like this:

```tsx filename=app/entry.rsc.tsx
import {
  createTemporaryReferenceSet,
  decodeAction,
  decodeFormState,
  decodeReply,
  loadServerAction,
  renderToReadableStream,
} from "@vitejs/plugin-rsc/rsc";
import {
  RouterContextProvider,
  unstable_matchRSCServerRequest as matchRSCServerRequest,
} from "react-router";

import routes from "virtual:react-router/unstable_rsc/routes";
import routeDiscovery from "virtual:react-router/unstable_rsc/route-discovery";
import basename from "virtual:react-router/unstable_rsc/basename";
import allowedActionOrigins from "virtual:react-router/unstable_rsc/allowed-action-origins";
import clientVersion from "virtual:react-router/unstable_rsc/client-version";
import unstable_reactRouterServeConfig from "virtual:react-router/unstable_rsc/react-router-serve-config";

export { unstable_reactRouterServeConfig };

export function fetchServer(
  request: Request,
  requestContext?: RouterContextProvider,
) {
  return matchRSCServerRequest({
    allowedActionOrigins,
    basename,
    createTemporaryReferenceSet,
    decodeAction,
    decodeFormState,
    decodeReply,
    loadServerAction,
    clientVersion,
    request,
    requestContext,
    routes,
    routeDiscovery,
    generateResponse(match, options) {
      return new Response(
        renderToReadableStream(match.payload, options),
        {
          status: match.statusCode,
          headers: match.headers,
        },
      );
    },
  });
}

export default {
  async fetch(
    request: Request,
    requestContext?: RouterContextProvider,
  ) {
    if (
      requestContext &&
      !(requestContext instanceof RouterContextProvider)
    ) {
      requestContext = undefined;
    }

    const ssr = await import.meta.viteRsc.loadModule<
      typeof import("./entry.ssr")
    >("ssr", "index");

    return await ssr.generateHTML(
      request,
      await fetchServer(request, requestContext),
    );
  },
};

if (import.meta.hot) {
  import.meta.hot.accept();
}
```

<docs-info>

To type the `virtual:react-router/unstable_rsc/*` imports, add `"@react-router/dev/rsc-types"` to `compilerOptions.types` in your `tsconfig.json`.

</docs-info>

The `virtual:react-router/unstable_rsc/*` modules provide your route config and the values of `react-router.config.ts`. Keep passing them when you customize the file:

- `clientVersion` lets React Router [reload stale tabs][new-versions] after a deployment.
- `allowedActionOrigins`, `basename`, and `routeDiscovery` apply the matching config options.
- `unstable_reactRouterServeConfig` tells [`react-router-serve`][react-router-serve] where the client assets are.

Pass `options` from `generateResponse` to `renderToReadableStream`. React Router uses its `onError` to handle redirects and responses thrown while rendering server components.

## Reporting Errors

Pass `onError` to report server errors to a service. It replaces the default `console.error` logging:

```tsx filename=app/entry.rsc.tsx
return matchRSCServerRequest({
  onError(error) {
    if (!request.signal.aborted) {
      reportError(error);
    }
  },
  // ...
});
```

See [Errors and Redirects][logging-errors] for which errors it receives.

## Wrapping the Default Entry

To add behavior around the default entry without copying it, import it:

```tsx filename=app/entry.rsc.tsx
import defaultEntry from "@react-router/dev/config/default-rsc-entries/entry.rsc";
import { RouterContextProvider } from "react-router";

export { unstable_reactRouterServeConfig } from "@react-router/dev/config/default-rsc-entries/entry.rsc";

export default {
  fetch(request: Request): Promise<Response> {
    console.log("Handling request:", request.url);
    return defaultEntry.fetch(
      request,
      new RouterContextProvider(),
    );
  },
};

if (import.meta.hot) {
  import.meta.hot.accept();
}
```

[match-rsc-server-request]: ./matchRSCServerRequest
[entry-ssr]: ./entry.ssr.tsx
[new-versions]: ../../start/rsc/deploying#deploying-new-versions
[react-router-serve]: ../other-api/serve
[logging-errors]: ../../start/rsc/error-handling#logging-errors
