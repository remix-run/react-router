Revalidate loaders after a navigation action when a fetcher reload lands while the action is pending

- Before this change, a fetcher reload that finished while a form submission's action was pending cleared the submission's revalidation, so when the action redirected or posted to a different URL, reused routes such as layouts kept loader data from before the mutation.
