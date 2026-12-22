Abort pending RSC stream work after a timeout in RSC modes, matching Framework Mode's default timeout

- `unstable_matchRSCServerRequest` accepts a `streamTimeout` option (in milliseconds), defaulting to `4950` to match Framework Mode
- The timer starts when `generateResponse` is called and covers the entire RSC stream render, including async Server Components and any other pending promises — not only promises returned from loaders or actions
- When it elapses, the `signal` passed to `generateResponse` aborts. Pass `generateResponse`'s `options` through to `renderToReadableStream` (as the default RSC Framework Mode `entry.rsc` does) for the timeout to apply
- An `<Await>` in a Client Component renders its `errorElement` on timeout. A pending Server Component, including an `<Await>` rendered in one, throws to the nearest error boundary
- In RSC Framework Mode, customize `streamTimeout` by revealing `entry.rsc` (`react-router reveal entry.rsc`) and passing it to `unstable_matchRSCServerRequest`
- Timeouts are not reported to `onError`
