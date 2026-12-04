Pass fetcher submissions to `shouldRevalidate` through consecutive redirects, as navigations already do

- When a `fetcher.submit` action redirects to a route whose loader redirects again, `shouldRevalidate` on the next location now receives the fetcher's `formMethod`/`formData`
- A 307/308 redirect from a loader no longer re-submits the earlier action's submission to the redirect target
