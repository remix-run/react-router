Check redirects thrown or returned from server middleware for external navigation

- A redirect `Response` that middleware builds without `redirect()` is now checked the same way as one from a loader or action. Explicit external locations such as `https://example.com/path` or `//example.com/path` still redirect. Locations that only become external once the browser parses them, such as `///example.com/path` or `/\example.com/path`, throw "External navigation is not allowed".
