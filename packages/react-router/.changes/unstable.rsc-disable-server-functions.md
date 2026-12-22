Add `serverFunctions` option to `unstable_matchRSCServerRequest`

- Defaults to `true` to preserve existing Server Function behavior.
- Set `serverFunctions: false` to refuse `rsc-action-id` mutation requests with `400 Bad Request` before middleware or body decoding and skip `decodeAction` / `decodeFormState` on form submissions so they are handled as normal route `action` requests.
