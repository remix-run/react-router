Support `routeDiscovery.manifestPath` in `matchRSCServerRequest`

- The option was accepted but ignored. When it's set, lazy route discovery now requests `<basename><manifestPath>?paths=...`, and URLs ending in `.manifest` match your routes like any other URL.
- When it's not set, route manifests are still requested from URLs ending in `.manifest`
- Those default requests now use `/_.manifest` instead of `/.manifest` for the root route and for multiple paths, matching `/_.rsc` and `/_.data` requests
