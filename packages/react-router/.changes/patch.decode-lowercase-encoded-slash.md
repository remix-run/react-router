Decode lowercase `%2f` (in addition to `%2F`) when reading dynamic params in `matchPath`, so percent-encoded slashes are handled case-insensitively per RFC 3986.
