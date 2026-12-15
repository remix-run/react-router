Reject redirect and navigation targets that begin with three or more slashes, or with a backslash after the first two slashes

- Protocol-relative destinations must be exactly `//` followed by a host, as before. `//example.com/path` still works when passed explicitly.
- Scheme-prefixed destinations with extra slashes, such as `https:///example.com/path`, are rejected as external navigations.
