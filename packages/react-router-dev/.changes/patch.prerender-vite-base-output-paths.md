Strip Vite's `base` path prefix from prerendered output paths inside `build/client` in Framework and RSC Framework modes so static deployments under a subpath (e.g. `base: "/test/"` with `basename: "/test/"`) write files directly into `build/client/` instead of nesting them under `build/client/{base}/`

- Allow `basename` without a trailing slash when Vite's `base` has a trailing slash (e.g. `base: "/test/"` with `basename: "/test"`) and ensure SPA fallback prerender requests include a trailing slash
- Preserve `build/client/{basename}/` output paths when Vite's `base` is `"/"` and strip only `base` when `basename` is nested inside `base`
