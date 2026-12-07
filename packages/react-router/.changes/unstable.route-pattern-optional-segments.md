Fix optional segments with `future.unstable_routePatternMatching`

- Match route paths that start with an optional segment (`:lang?/categories`) or omit an earlier optional segment (`/x/a?/:p?` at `/x/b`)
- Accept absolute child routes under optional parents the same way the legacy matcher does, instead of throwing
- Break ties between equally specific matches by filling earlier optional segments first, like the legacy matcher
- During route discovery, call `patchRoutesOnNavigation` with the next partially matching branch when patching the most specific one doesn't produce a match
