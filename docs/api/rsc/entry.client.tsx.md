---
title: entry.client.tsx (RSC)
unstable: true
---

# entry.client.tsx (RSC)

[MODES: rsc]

<docs-warning>React Server Components support is experimental and subject to breaking changes in minor/patch releases. Please use with caution and pay **very** close attention to release notes for relevant changes.</docs-warning>

## Summary

<docs-info>
This file is optional
</docs-info>

The browser entry in RSC Framework Mode. It reads the RSC payload embedded in the HTML with [`unstable_getRSCStream`][get-rsc-stream], hydrates the document with [`unstable_RSCHydratedRouter`][rsc-hydrated-router], and lets React call [Server Functions][server-functions] through [`unstable_createCallServer`][create-call-server]. It replaces the Framework Mode [`entry.client.tsx`][framework-entry-client], which uses `HydratedRouter` and doesn't work in RSC Framework Mode.

## Generating `entry.client.tsx`

Reveal the default file with:

```shellscript nonumber
npx react-router reveal entry.client
```

It looks like this:

```tsx filename=app/entry.client.tsx
import "virtual:react-router/unstable_rsc/inject-hmr-runtime";

import {
  createFromReadableStream,
  createTemporaryReferenceSet,
  encodeReply,
  setServerCallback,
} from "@vitejs/plugin-rsc/browser";
import { startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import {
  unstable_createCallServer as createCallServer,
  unstable_getRSCStream as getRSCStream,
  unstable_RSCHydratedRouter as RSCHydratedRouter,
  type unstable_RSCPayload as RSCPayload,
} from "react-router/dom";

setServerCallback(
  createCallServer({
    createFromReadableStream,
    createTemporaryReferenceSet,
    encodeReply,
  }),
);

createFromReadableStream<RSCPayload>(getRSCStream()).then(
  (payload) => {
    startTransition(async () => {
      const formState =
        payload.type === "render"
          ? await payload.formState
          : undefined;

      hydrateRoot(
        document,
        <StrictMode>
          <RSCHydratedRouter
            createFromReadableStream={
              createFromReadableStream
            }
            payload={payload}
          />
        </StrictMode>,
        { formState },
      );
    });
  },
);
```

<docs-info>

To type the `virtual:react-router/unstable_rsc/*` imports, add `"@react-router/dev/rsc-types"` to `compilerOptions.types` in your `tsconfig.json`.

</docs-info>

Keep the `inject-hmr-runtime` import when you customize the file. It connects the dev server's HMR updates to the router.

To customize the requests React Router makes, pass a `fetch` function to `RSCHydratedRouter` (navigations, revalidations, and route discovery) and to `createCallServer` (Server Function calls). To provide `context` to client loaders, actions, and middleware, pass `getContext` to `RSCHydratedRouter`.

[get-rsc-stream]: ./getRSCStream
[rsc-hydrated-router]: ./RSCHydratedRouter
[create-call-server]: ./createCallServer
[server-functions]: ../../start/rsc/server-functions
[framework-entry-client]: ../framework-conventions/entry.client.tsx
