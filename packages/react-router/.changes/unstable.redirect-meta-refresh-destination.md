Write redirect destinations the way the browser follows them, for RSC `Location` headers and meta refresh tags

- A redirect location that starts with a quote is now resolved before it is written into a meta refresh tag, so it can no longer send the document to another origin.
- Same-origin redirect destinations are written as a path, for both `Location` headers and meta refresh tags. Explicit external destinations are written as given.
