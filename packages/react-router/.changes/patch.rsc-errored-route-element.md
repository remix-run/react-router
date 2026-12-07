Skip rendering an RSC route's server `Component` when the route has a `loader`, has no `clientLoader`, holds an error, and has no entry in `loaderData`

- The client renders the applicable error boundary instead, so this avoids a wasted server render and a secondary error passed to `onError`
