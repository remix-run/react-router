Fix `error.statusText` for thrown `data()` values that set a `status` without a `statusText`

- Previously `throw data("Not here", 404)` produced an `ErrorResponse` with status `404` and statusText `"Internal Server Error"`
- The `"Internal Server Error"` default now only applies when the status defaults to (or is explicitly) `500`; other statuses get an empty `statusText`, matching a thrown `Response` without one
