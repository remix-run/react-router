Fix RSC Framework Mode HMR dropping route updates

- Keep a route's `clientLoader`, `clientAction`, `clientMiddleware`, `meta`, `links` and `shouldRevalidate` when only some of its route module chunks update
- Keep earlier HMR updates and newly discovered routes when another HMR update arrives before a navigation
