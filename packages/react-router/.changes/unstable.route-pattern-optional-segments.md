Fix optional segments with `future.unstable_routePatternMatching`

- Match route paths that start with an optional segment (`:lang?/categories`) or omit an earlier optional segment (`/x/a?/:p?` at `/x/b`)
- Accept absolute child routes under optional or splat parents the same way the legacy matcher does, instead of throwing
- Break ties between equally specific matches like the legacy matcher: prefer earlier siblings, fill earlier optional segments first, and prefer index and `path: ""` children. Where these rules contradict each other (equally specific matches at different depths below an optional parent, such as a pathless layout next to two siblings), take the first match no other tied match goes before
- During route discovery, call `patchRoutesOnNavigation` with the next partially matching branch when patching the most specific one doesn't produce a match, or only a dynamic or catch-all match that branch could still beat
- Don't match pathnames without a leading slash, match pathnames with malformed percent-encoding as written like the legacy matcher, and don't throw on unpaired UTF-16 surrogates
