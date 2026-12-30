Abort a pending navigation when a fetcher redirect interrupts it

- The interrupted navigation was never aborted, so when its loaders or action settled later it still completed and replaced the redirect destination
