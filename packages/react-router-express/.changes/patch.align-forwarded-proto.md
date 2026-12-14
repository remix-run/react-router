Align `X-Forwarded-Proto` handling with the dev server

- With `trust proxy` enabled, only `http` or `https` is used for `request.url`. Other values fall back to the connection's protocol.
