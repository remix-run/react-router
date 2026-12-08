Fix navigations stuck in a `loading` state with an `Expected fetcher` error after a fetcher redirect

- When a fetcher action or loader redirects and the same fetcher key is loaded or submitted again before that redirect navigation completes, the redirect no longer marks the new call's fetcher as done, and later navigations no longer reject with `Expected fetcher: <key>`
- When a fetcher's loader redirects during `router.revalidate()`/`useRevalidator().revalidate()`, the redirect navigation now completes instead of staying in `loading` forever
