
import * as Vite from "vite";

//#region vite/plugin.d.ts
type ReactRouterVitePlugin = () => Vite.Plugin[];
/**
 * React Router [Vite plugin.](https://vitejs.dev/guide/using-plugins.html)
 */
declare const reactRouterVitePlugin: ReactRouterVitePlugin;
//#endregion
//#region vite/rsc/plugin.d.ts
/**
 * The Vite plugin for RSC Framework Mode. Use it in place of `reactRouter()`,
 * followed by [`@vitejs/plugin-react`](https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-react)
 * and [`@vitejs/plugin-rsc`](https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-rsc).
 * `@vitejs/plugin-rsc` must come after it.
 *
 * It reads `react-router.config.ts` and `routes.ts`, and fails the build for
 * config options that RSC Framework Mode doesn't support.
 *
 * @example
 * import { unstable_reactRouterRSC as reactRouterRSC } from "@react-router/dev/vite";
 * import react from "@vitejs/plugin-react";
 * import rsc from "@vitejs/plugin-rsc";
 * import { defineConfig } from "vite";
 *
 * export default defineConfig({
 *   plugins: [reactRouterRSC(), react(), rsc()],
 * });
 *
 * @name unstable_reactRouterRSC
 * @public
 * @category RSC
 * @mode rsc
 * @returns The Vite plugins for RSC Framework Mode.
 */
declare function reactRouterRSCVitePlugin(): Vite.PluginOption[];
//#endregion
export { reactRouterVitePlugin as reactRouter, reactRouterRSCVitePlugin as unstable_reactRouterRSC };