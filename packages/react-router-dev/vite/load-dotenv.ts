import type * as Vite from "vite";

// Values this module wrote into `process.env` on a previous load. Vite gives
// existing `process.env` values priority over `.env` files, so without
// dropping these first, a dev server restart after editing `.env` would keep
// the stale values.
const injectedEnv = new Map<string, string>();

export async function loadDotenv({
  rootDirectory,
  viteUserConfig,
  mode,
}: {
  rootDirectory: string;
  viteUserConfig: Vite.UserConfig;
  mode: string;
}) {
  const vite = await import("vite");

  for (const [key, value] of injectedEnv) {
    // Leave values that were changed by someone else since we set them
    if (process.env[key] === value) {
      delete process.env[key];
    }
  }
  injectedEnv.clear();

  const env = vite.loadEnv(
    mode,
    viteUserConfig.envDir ?? rootDirectory,
    // We override the default prefix of "VITE_" with a blank string since
    // we're targeting the server, so we want to load all environment
    // variables, not just those explicitly marked for the client
    "",
  );

  for (const [key, value] of Object.entries(env)) {
    // Only track values that came from `.env` files, not real env vars
    if (process.env[key] === undefined) {
      injectedEnv.set(key, value);
    }
    process.env[key] = value;
  }
}
