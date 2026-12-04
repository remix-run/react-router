Pass fetcher submissions to `shouldRevalidate` through consecutive redirects, as navigations already do

- When a `fetcher.submit` action redirects to a location whose loader or revalidating fetcher redirects again, `shouldRevalidate` on the next location now receives the fetcher's `formMethod`/`formData`
- A 307/308 redirect from a loader after a `<Form>` or fetcher submission redirect no longer re-submits that submission to the redirect target; it loads the target with a `GET`
