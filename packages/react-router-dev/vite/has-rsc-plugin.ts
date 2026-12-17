import type * as Vite from "vite";

import { getVite, preloadVite } from "./vite";
import { pickViteResolveConfig, type ResolveConfig } from "./vite-runner";

export async function resolveViteCliConfig({
  root,
  viteBuildOptions: { config, logLevel, mode },
}: {
  root: string;
  viteBuildOptions: {
    config?: string;
    logLevel?: Vite.LogLevel;
    mode?: string;
  };
}): Promise<{ isRsc: boolean; viteResolve: ResolveConfig | undefined }> {
  await preloadVite();
  const vite = getVite();
  const viteConfig = await vite.resolveConfig(
    {
      configFile: config,
      logLevel,
      mode: mode ?? "production",
      root,
    },
    "build", // command
    "production", // default mode
    "production", // default NODE_ENV
  );
  return {
    isRsc: viteConfig.plugins.some(
      (plugin) => plugin?.name === "react-router/rsc",
    ),
    viteResolve: pickViteResolveConfig(viteConfig.resolve),
  };
}

export async function loadViteResolveConfig({
  root,
  configFile,
  mode,
}: {
  root: string;
  configFile?: string;
  mode: string;
}): Promise<ResolveConfig | undefined> {
  await preloadVite();
  const vite = getVite();
  try {
    const loaded = await vite.loadConfigFromFile(
      { command: "serve", mode },
      configFile,
      root,
      "silent",
    );
    return pickViteResolveConfig(loaded?.config?.resolve);
  } catch (error) {
    if (configFile) {
      throw error;
    }
    return undefined;
  }
}

export async function hasReactRouterRscPlugin(args: {
  root: string;
  viteBuildOptions: {
    config?: string;
    logLevel?: Vite.LogLevel;
    mode?: string;
  };
}): Promise<boolean> {
  const { isRsc } = await resolveViteCliConfig(args);
  return isRsc;
}
