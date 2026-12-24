Fix data request redirects to the basename root with a search or hash

- With `basename: "/base"`, `redirect("/?q=1")` returned from a server `loader` or `action` navigated to `/base/base?q=1` instead of `/base?q=1`
