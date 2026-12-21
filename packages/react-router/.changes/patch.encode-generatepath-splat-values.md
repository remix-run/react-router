Encode splat (`*`) values per segment in `generatePath`, matching named params and `href()`

- Splat values are pathnames, so `?`, `#`, `%`, whitespace, backslashes, and non-ASCII characters are now percent-encoded instead of changing the URL structure
- You should pass unencoded splat values to `generatePath`
- ⚠️ This may be a breaking bug fix if you were relying on this behavior and pre-encoding your splat params before passing them to `generatePath`
