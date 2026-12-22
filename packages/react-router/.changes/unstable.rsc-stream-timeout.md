Reject streamed promises that are still pending after a timeout in RSC modes, as Framework Mode does

- `unstable_matchRSCServerRequest` accepts a `streamTimeout` option (in milliseconds), which defaults to `4950` to match Framework Mode
- When it elapses, the `signal` passed to `generateResponse` aborts. Pass `generateResponse`'s `options` through to `renderToReadableStream`, as the default RSC Framework Mode `entry.rsc` does, so pending promises reject and `<Await>` renders its `errorElement`
- The timeout isn't reported to `onError`
