Don't render the server `ErrorBoundary`, `HydrateFallback` or `Layout` of RSC routes below the boundary rendering an error, since an ancestor's middleware may have thrown before their middleware ran

- Client `ErrorBoundary` and `HydrateFallback` components are still included for those routes when the route has no `Layout` or a client `Layout`
