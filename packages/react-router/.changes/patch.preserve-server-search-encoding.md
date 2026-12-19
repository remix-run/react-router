Keep the original query string encoding in the location the server handler matches, so `useLocation().search` during SSR matches what the client reads from `window.location`
