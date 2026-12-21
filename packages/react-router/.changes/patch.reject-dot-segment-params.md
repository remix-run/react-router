Throw in `generatePath` and `href` when a param value would produce a `..` path segment

- URLs resolve `..` segments (even when percent-encoded as `%2E%2E`), so `generatePath("/users/:id/edit", { id: ".." })` would point at `/edit` instead of `/users/:id/edit`
- Splat (`*`) values may still contain `..` segments that stay within the splat (e.g. `"a/../b"`), but throw if a `..` would climb above the splat (e.g. `generatePath("/files/*", { "*": "../admin" })`)
- ⚠️ This may be a breaking bug fix if you were relying on this behavior; validate user-supplied params before passing them to `generatePath` or `href`
