Fix `<Link mask>` and `navigate(to, { mask })` writing a different URL to the address bar than the link's `href` when using a `basename` or a relative mask

- Relative masks resolve from the root, the same way as the `href`, and the `basename` is prepended before the URL is written to history
- `useLocation().mask` no longer includes the `basename` after a back/forward navigation to a masked history entry
- A search- or hash-only mask without a current mask now writes the root URL (i.e. `/app?image=2`), matching the `href` it renders, instead of keeping the current pathname
