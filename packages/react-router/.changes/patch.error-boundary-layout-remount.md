Keep ancestor layouts (including the Framework Mode root `Layout`) mounted when a data error surfaces to or clears from an error boundary

- `useRouteError()` now returns `undefined` instead of `null` when called outside of an error state (e.g. inside a root `Layout` on the happy path)
