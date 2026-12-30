Settle unmounted fetchers whose `fetcher.load` was aborted by a revalidation or submission

- Before this change, a `fetcher.load` that was aborted by `revalidate()` or an action submission and not reloaded left its fetcher in the `loading` state in `useFetchers()` forever. This happened when the component unmounted before the interruption, and when a form submission left the page that held the fetcher.
