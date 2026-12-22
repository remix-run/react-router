Add `unstable_serverFunctions` config option to disable Server Functions in RSC Framework Mode

- Defaults to `true`; set `unstable_serverFunctions: false` in `react-router.config.ts` to opt out of Server Functions completely.
- Fails builds and dev server transforms when any `"use server"` directive (module-level or inline, in app code or dependencies bundled by Vite) is encountered, leaves `virtual:vite-rsc/server-references` empty, and rejects dev server reference validation.
- Default `entry.rsc.tsx` passes `serverFunctions: false` to `matchRSCServerRequest` (omitting `decodeAction`, `decodeFormState`, `decodeReply`, and `loadServerAction`), and default `entry.client.tsx` skips `setServerCallback`.
- Rejects `unstable_serverFunctions` when used outside RSC Framework Mode.
- Custom `entry.rsc` files that call `matchRSCServerRequest` must import `virtual:react-router/unstable_rsc/server-functions` and pass it as the `serverFunctions` option when the config is `false`. The build and dev server error if they don't load it.
