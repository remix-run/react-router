import type * as Vite from "vite";

// Values this module wrote into `process.env` on a previous load, per env
// directory. Vite gives existing `process.env` values priority over `.env`
// files, so without dropping these first, a dev server restart after editing
// `.env` would keep the stale values.
const injectedEnvByDir = new Map<string | false, Map<string, string>>();

// Environment variable names are case-insensitive on Windows
const normalizeKey = (key: string) =>
  process.platform === "win32" ? key.toUpperCase() : key;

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
  const envDir = viteUserConfig.envDir ?? rootDirectory;

  for (const [key, value] of injectedEnvByDir.get(envDir) ?? []) {
    // Leave values that were changed by someone else since we set them
    if (process.env[key] === value) {
      delete process.env[key];
    }
  }

  // Captured before `loadEnv`, which itself writes some `.env` values (such as
  // `BROWSER`) into `process.env`
  const existingKeys = new Set(Object.keys(process.env).map(normalizeKey));
  const env = vite.loadEnv(
    mode,
    envDir,
    // We override the default prefix of "VITE_" with a blank string since
    // we're targeting the server, so we want to load all environment
    // variables, not just those explicitly marked for the client
    "",
  );

  const injectedEnv = new Map<string, string>();
  for (const [key, value] of Object.entries(env)) {
    // Only track values that came from `.env` files, not real env vars
    if (!existingKeys.has(normalizeKey(key))) {
      injectedEnv.set(key, value);
    }
    process.env[key] = value;
  }
  injectedEnvByDir.set(envDir, injectedEnv);
}
