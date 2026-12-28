Keep a leading quote from being stripped in prerendered redirect pages

- A redirect location that starts with a quote is written into the meta refresh tag with a `./` prefix, so the browser keeps it as a relative path instead of following it to another origin. Leading whitespace is dropped, as the URL parser does for a `Location` header.
- Prerendering a redirect to a location that only becomes external once the browser parses it, such as `///example.com/path`, now throws `external navigation is not allowed`. Explicit external locations are unchanged.
