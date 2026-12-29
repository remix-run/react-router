Fix `react-router-serve` not stopping after `SIGTERM` or `SIGINT`

- Requests that arrive on open keep-alive connections during shutdown are answered with `Connection: close`, so a client or proxy that reuses its connections no longer keeps the server running.
- The process exits once the last request is done, even if something like a database pool is still open. If the app has its own listener for the signal, the app still decides when to exit.
