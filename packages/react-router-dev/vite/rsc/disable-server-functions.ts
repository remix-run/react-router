import type * as Vite from "vite";
import path from "pathe";

import * as babel from "../babel";

const NON_JS_RE =
  /\.(css|less|sass|scss|styl|stylus|pcss|postcss|sss|json)(\?|$)/i;
const TS_ONLY_RE = /\.[cm]?ts$/i;
const SERVER_REFERENCES_VIRTUAL_ID = "virtual:vite-rsc/server-references";
const RESOLVED_SERVER_REFERENCES_VIRTUAL_ID =
  "\0" + SERVER_REFERENCES_VIRTUAL_ID;
const REFERENCE_VALIDATION_PREFIX = "\0virtual:vite-rsc/reference-validation?";

export type UseServerDirectiveLocation = {
  line: number;
  column: number;
};

export function findUseServerDirective(
  code: string,
  filename: string,
): UseServerDirectiveLocation | null {
  if (!code.includes("use server")) {
    return null;
  }

  let plugins: Array<"typescript" | "jsx"> = TS_ONLY_RE.test(filename)
    ? ["typescript"]
    : ["typescript", "jsx"];

  let ast: babel.ParseResult<babel.Babel.File>;
  try {
    ast = babel.parse(code, {
      sourceType: "unambiguous",
      plugins,
    });
  } catch {
    return null;
  }

  for (let directive of ast.program.directives) {
    if (directive.value.value === "use server") {
      return directive.loc
        ? {
            line: directive.loc.start.line,
            column: directive.loc.start.column,
          }
        : { line: 1, column: 0 };
    }
  }

  let found: UseServerDirectiveLocation | null = null;
  babel.traverse(ast, {
    Function(nodePath) {
      if (found) {
        nodePath.stop();
        return;
      }
      let body = nodePath.node.body;
      if (!babel.t.isBlockStatement(body)) {
        return;
      }
      for (let directive of body.directives) {
        if (directive.value.value === "use server") {
          found = directive.loc
            ? {
                line: directive.loc.start.line,
                column: directive.loc.start.column,
              }
            : { line: 1, column: 0 };
          nodePath.stop();
          return;
        }
      }
    },
  });

  return found;
}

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
    transform(code, id) {
      if (!isDisabled()) return;
      if (id.startsWith("\0") || NON_JS_RE.test(id)) return;
      if (!code.includes("use server")) return;

      let [filename] = id.split("?");
      let directive = findUseServerDirective(code, filename);
      if (!directive) return;

      let displayPath = path.relative(getRootDirectory(), filename);
      let message =
        `"use server" directive is not allowed when \`unstable_serverFunctions\` is \`false\` ` +
        `(${displayPath}:${directive.line}:${directive.column + 1}). ` +
        `Remove the "use server" directive or re-enable \`unstable_serverFunctions\`.`;
      this.error(message, directive);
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
