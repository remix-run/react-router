Fix RSC Framework Mode reloading the page when editing a route module that exports `shouldRevalidate`, `handle`, `meta` or `links`

- These routes now Fast Refresh and keep their state, and the router uses the edited exports
- This also applies to a `clientLoader`, `clientAction` or `clientMiddleware` that shares code with the route's other exports, so isn't split into its own chunk
- Editing a route module reruns its `loader` even when its `shouldRevalidate` returns `false`, as in Framework Mode
