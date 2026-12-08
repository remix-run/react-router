Fix `<Link mask>` and `navigate(to, { mask })` writing a different URL to the address bar than the link's `href` when using a `basename` or a relative mask

- Relative masks resolve from the root, the same way as the `href`, and the `basename` is prepended before the URL is written to history
- A same-origin absolute mask URL (i.e. `http://localhost/app/images/1`) is trimmed to its path, search and hash, without the `basename` if it already has one, instead of becoming `/http:/localhost/...`; navigating with a cross-origin mask throws
- An object mask (i.e. `{ pathname: "/images/2" }`) no longer inherits the current mask's search and hash in `navigate()`, matching the `href` `<Link>` renders and how `to` resolves
- `useLocation().mask` no longer includes the `basename` after a back/forward navigation to a masked history entry
- A search- or hash-only mask without a current mask now writes the root URL (i.e. `/app?image=2`), matching the `href` it renders, instead of keeping the current pathname
