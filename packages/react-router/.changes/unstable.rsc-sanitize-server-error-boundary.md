Sanitize errors passed to a server `ErrorBoundary` in RSC production builds, matching the errors client `ErrorBoundary` components receive

- An `Error` is replaced with a generic `Error("Unexpected Server Error")` without a stack when `NODE_ENV` is `production`
- Route error responses keep their `status`, `statusText` and `data`, and the original `Error` inside internal error responses is sanitized the same way
- `onError` still receives the original error
