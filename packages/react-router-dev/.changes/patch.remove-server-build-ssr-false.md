Remove the server build directory again after building with `ssr: false`

- Builds using `@cloudflare/vite-plugin` are unchanged, since its preview and deploy tooling read that directory
