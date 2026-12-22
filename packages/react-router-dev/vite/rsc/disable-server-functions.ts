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
  getRSCEntry,
  serverFunctionsModule,
}: {
  isDisabled: () => boolean;
  getRootDirectory: () => string;
  getViteConfig: () => Vite.ResolvedConfig | undefined;
  getRSCEntry: () => string;
  serverFunctionsModule: { id: string; resolvedId: string };
}): Vite.Plugin {
  // A custom entry that doesn't import the config value still decodes requests.
  // Only static imports count, since the entry also leads to every route module
  // through dynamic imports. The default entry imports it, so entries that wrap
  // it pass.
  async function validateEntry(
    entryId: string,
    getStaticImports: (id: string) => Promise<readonly string[]>,
  ) {
    let queue = [entryId];
    let seen = new Set(queue);
    for (let id of queue) {
      if (id === serverFunctionsModule.resolvedId) return;
      for (let importedId of await getStaticImports(id)) {
        if (!seen.has(importedId)) {
          seen.add(importedId);
          queue.push(importedId);
        }
      }
    }
    throw new Error(
      `${path.relative(getRootDirectory(), getRSCEntry())} must opt out of ` +
        "Server Functions when `unstable_serverFunctions` is `false`. Add " +
        `\`import serverFunctions from "${serverFunctionsModule.id}"\` and pass ` +
        "`serverFunctions` to `matchRSCServerRequest`.",
    );
  }

  return {
    name: "react-router/rsc/disable-server-functions",
    configureServer(server) {
      return () => {
        server.middlewares.use(async (_req, _res, next) => {
          try {
            let vite = getVite();
            let rsc = server.environments.rsc;
            if (isDisabled() && vite.isRunnableDevEnvironment(rsc)) {
              let entry = await rsc.pluginContainer.resolveId(getRSCEntry());
              let entryId = entry?.id ?? getRSCEntry();
              await rsc.runner.import(entryId);
              await validateEntry(entryId, async (id) => {
                let deps =
                  rsc.moduleGraph.getModuleById(id)?.transformResult?.deps ??
                  [];
                let modules = await Promise.all(
                  deps.map((url) =>
                    rsc.moduleGraph.getModuleByUrl(
                      url.replace(/^\/@id\//, "").replace("__x00__", "\0"),
                    ),
                  ),
                );
                return modules.flatMap((mod) => mod?.id ?? []);
              });
            }
            next();
          } catch (error) {
            next(error);
          }
        });
      };
    },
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
    async buildEnd(error) {
      if (error || !isDisabled()) return;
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
      // The scan build turns dynamic imports into static ones
      if (manager?.isScanBuild) return;

      let entry = await this.resolve(getRSCEntry());
      await validateEntry(
        entry?.id ?? getRSCEntry(),
        async (id) => this.getModuleInfo(id)?.importedIds ?? [],
      );

      let metaMap = manager?.serverReferences?.metaMap;
      if (metaMap && metaMap.size > 0) {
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
