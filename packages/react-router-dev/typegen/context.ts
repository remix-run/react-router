import {
  createConfigLoader,
  type ConfigLoader,
  type ResolvedReactRouterConfig,
} from "../config/config";
import type * as ViteRunner from "../vite/vite-runner";

export type Context = {
  rootDirectory: string;
  configLoader: ConfigLoader;
  config: ResolvedReactRouterConfig;
  rsc: boolean;
};

export async function createContext({
  rootDirectory,
  watch,
  mode,
  rsc,
  viteResolve,
}: {
  rootDirectory: string;
  watch: boolean;
  mode: string;
  rsc: boolean;
  viteResolve?: ViteRunner.ResolveConfig;
}): Promise<Context> {
  const configLoader = await createConfigLoader({
    rootDirectory,
    mode,
    watch,
    viteResolve,
  });
  const configResult = await configLoader.getConfig();

  if (!configResult.ok) {
    throw new Error(configResult.error);
  }

  const config = configResult.value;

  return {
    configLoader,
    rootDirectory,
    config,
    rsc,
  };
}
