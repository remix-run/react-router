Keep the newer loader data when a fetcher action completes a navigation that is still waiting for a `lazy` route

- The navigation used to finish a second time with its older data, so a saved value could revert on screen and fetchers could stay in the `loading` state
