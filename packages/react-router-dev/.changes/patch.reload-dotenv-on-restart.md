Pick up edited `.env` values when the Vite dev server restarts, which previously kept the old values because they had already been written to `process.env`

- Prerendering now loads the `.env` files for the build's `--mode` only, instead of also filling in values from `.env.production`
