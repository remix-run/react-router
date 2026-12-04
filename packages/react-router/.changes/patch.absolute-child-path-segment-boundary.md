Throw the documented error when an absolute child route path shares only a string prefix with its parent path (i.e. `/users` nested under `/user`) instead of silently matching it at `/user/s`

- When the parent routes have no optional segments, an absolute child path with optional segments now throws the same error when none of its variants fits its parent path (i.e. `/not/users/:id?` nested under `/users`), instead of being silently discarded
