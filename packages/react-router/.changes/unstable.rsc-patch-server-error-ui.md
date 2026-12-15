Don't render a server `ErrorBoundary` or `Layout` in RSC route discovery patches, since patched routes aren't matched and their middleware doesn't run

- Patches still include the early `errorElement` when the route's `ErrorBoundary` and `Layout` are client components
- A route's server error UI renders when the route is matched, after its middleware
