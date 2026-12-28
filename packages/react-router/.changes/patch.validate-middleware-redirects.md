Check every redirect the static handler returns or throws for external navigation

- A redirect `Response` that middleware builds without `redirect()` is now checked, as is one from an error render or from lazily loaded middleware. Raw redirect `Response`s from loaders and actions get the same stricter check, so an implicit external location that names the request's own host is now rejected there too.
- Explicit external locations such as `https://example.com/path` or `//example.com/path` still redirect.
- Locations that only become external once the browser parses them, such as `///example.com/path` or `/\example.com/path`, are rejected with `External navigation is not allowed`, even when they name the request's own host. A `Location` that cannot be parsed as a URL is rejected with the URL parse error.
- In Framework mode the request responds with a 500 and the error is reported to `handleError`. When calling `staticHandler.query()` or `queryRoute()` directly, they reject with the error. In RSC modes, a rejected redirect on a render request makes `matchRSCServerRequest` reject.
