Encode splat (`*`) values per segment in `generatePath`, matching named params and `href()`

- Splat values are pathnames, so `?`, `#`, `%`, whitespace, backslashes, and non-ASCII characters are now percent-encoded instead of changing the URL structure
- Pass decoded splat values (for example from `useParams()`). Values that are already percent-encoded will now be encoded again.
