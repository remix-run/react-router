import type * as Vite from "vite";
import path from "pathe";

import { getVite } from "../vite";

const SERVER_REFERENCES_VIRTUAL_ID = "virtual:vite-rsc/server-references";
const RESOLVED_SERVER_REFERENCES_VIRTUAL_ID =
  "\0" + SERVER_REFERENCES_VIRTUAL_ID;
const REFERENCE_VALIDATION_PREFIX = "\0virtual:vite-rsc/reference-validation?";

export function disableServerFunctionsPlugin({
  isDisabled,
  getRootDirectory,
  getViteConfig,
}: {
  isDisabled: () => boolean;
  getRootDirectory: () => string;
  getViteConfig: () => Vite.ResolvedConfig | undefined;
}): Vite.Plugin {
  return {
    name: "react-router/rsc/disable-server-functions",
    resolveId(source) {
      if (!isDisabled()) return;
      if (source === SERVER_REFERENCES_VIRTUAL_ID) {
        return RESOLVED_SERVER_REFERENCES_VIRTUAL_ID;
      }
    },
    load(id) {
      if (!isDisabled()) return;
      if (id === RESOLVED_SERVER_REFERENCES_VIRTUAL_ID) {
        return {
          code: "export default {};\n",
          map: null,
        };
      }
      if (id.startsWith(REFERENCE_VALIDATION_PREFIX)) {
        let query = id.slice(REFERENCE_VALIDATION_PREFIX.length);
        if (new URLSearchParams(query).get("type") === "server") {
          this.error(
            "Server functions are disabled (`unstable_serverFunctions: false`).",
          );
        }
      }
    },
    async transform(code, id) {
      if (!isDisabled()) return;
      if (!code.includes("use server")) return;

      // Use the same parser and directive check as `@vitejs/plugin-rsc`, which
      // runs after this plugin, so we catch everything it would register
      let { findDirectives } = await import("@vitejs/plugin-rsc/transforms");
      let ast = await getVite().parseAstAsync(code);
      let [directive] = findDirectives(ast, "use server");
      if (!directive) return;

      let file = path.relative(getRootDirectory(), id.split("?")[0]);
      this.error(
        `"use server" directive is not allowed in ${file} when ` +
          "`unstable_serverFunctions` is `false`. Remove the directive or " +
          "re-enable `unstable_serverFunctions`.",
        (directive as { start?: number }).start,
      );
    },
    buildEnd() {
      if (!isDisabled()) return;
      if (
        this.environment.mode !== "build" ||
        this.environment.name !== "rsc"
      ) {
        return;
      }

      let viteConfig = getViteConfig();
      let viteRscPlugin = viteConfig?.plugins.find(
        (plugin) => plugin.name === "rsc:minimal",
      ) as
        | (Vite.Plugin & {
            api?: {
              manager?: {
                isScanBuild?: boolean;
                serverReferences?: {
                  metaMap?: Map<string, { importId: string }>;
                };
              };
            };
          })
        | undefined;

      let manager = viteRscPlugin?.api?.manager;
      let metaMap = manager?.serverReferences?.metaMap;
      if (manager && !manager.isScanBuild && metaMap && metaMap.size > 0) {
        let files: string[] = [];
        for (let id of metaMap.keys()) {
          files.push(path.relative(getRootDirectory(), id.split("?")[0]));
        }
        this.error(
          `Server references are not allowed when \`unstable_serverFunctions\` is \`false\`: ${files.join(", ")}`,
        );
      }
    },
  };
}
