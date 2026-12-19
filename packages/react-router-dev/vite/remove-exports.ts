import {
  findReferencedIdentifiers,
  deadCodeElimination,
} from "babel-dead-code-elimination";

import type { Babel, NodePath, ParseResult } from "./babel";
import { traverse } from "./babel";

export const removeExports = (
  ast: ParseResult<Babel.File>,
  exportsToRemove: readonly string[],
) => {
  let previouslyReferencedIdentifiers = findReferencedIdentifiers(ast);
  let exportsFiltered = false;
  let markedForRemoval = new Set<NodePath<Babel.Node>>();
  // Keep track of identifiers referenced by removed exports,
  // e.g. export { localName as exportName }, export default function localName
  let removedExportLocalNames = new Set<string>();

  traverse(ast, {
    ExportDeclaration(path) {
      // export { foo };
      // export { bar } from "./module";
      if (path.node.type === "ExportNamedDeclaration") {
        if (path.node.specifiers.length) {
          path.node.specifiers = path.node.specifiers.filter((specifier) => {
            // Filter out individual specifiers
            if (
              specifier.type === "ExportSpecifier" &&
              specifier.exported.type === "Identifier"
            ) {
              if (exportsToRemove.includes(specifier.exported.name)) {
                exportsFiltered = true;
                // Track the local identifier if it's different from the exported name
                if (
                  specifier.local &&
                  specifier.local.name !== specifier.exported.name
                ) {
                  removedExportLocalNames.add(specifier.local.name);
                }
                return false;
              }
            }
            return true;
          });
          // Remove the entire export statement if all specifiers were removed
          if (path.node.specifiers.length === 0) {
            markedForRemoval.add(path);
          }
        }

        // export const foo = ...;
        // export const [ foo ] = ...;
        if (path.node.declaration?.type === "VariableDeclaration") {
          let declaration = path.node.declaration;
          declaration.declarations = declaration.declarations.filter(
            (declaration) => {
              // export const foo = ...;
              // export const foo = ..., bar = ...;
              if (
                declaration.id.type === "Identifier" &&
                exportsToRemove.includes(declaration.id.name)
              ) {
                // Filter out individual variables
                exportsFiltered = true;
                return false;
              }

              // export const [ foo ] = ...;
              // export const { foo } = ...;
              if (
                declaration.id.type === "ArrayPattern" ||
                declaration.id.type === "ObjectPattern"
              ) {
                // NOTE: These exports cannot be safely removed, so instead we
                // validate them to ensure that any exports that are intended to
                // be removed are not present
                validateDestructuredExports(declaration.id, exportsToRemove);
              }

              return true;
            },
          );
          // Remove the entire export statement if all variables were removed
          if (declaration.declarations.length === 0) {
            markedForRemoval.add(path);
          }
        }

        // export function foo() {}
        if (path.node.declaration?.type === "FunctionDeclaration") {
          let id = path.node.declaration.id;
          if (id && exportsToRemove.includes(id.name)) {
            markedForRemoval.add(path);
          }
        }

        // export class Foo() {}
        if (path.node.declaration?.type === "ClassDeclaration") {
          let id = path.node.declaration.id;
          if (id && exportsToRemove.includes(id.name)) {
            markedForRemoval.add(path);
          }
        }
      }

      // export default ...;
      if (path.node.type === "ExportDefaultDeclaration") {
        if (exportsToRemove.includes("default")) {
          markedForRemoval.add(path);
          // Track the identifier being exported as default
          if (path.node.declaration) {
            if (path.node.declaration.type === "Identifier") {
              removedExportLocalNames.add(path.node.declaration.name);
            } else if (
              (path.node.declaration.type === "FunctionDeclaration" ||
                path.node.declaration.type === "ClassDeclaration") &&
              path.node.declaration.id
            ) {
              removedExportLocalNames.add(path.node.declaration.id.name);
            }
          }
        }
      }
    },
  });

  // Remove top-level property assignments to removed exports. Handles
  // `clientLoader.hydrate = true`, `Component.displayName = "..."`, etc.
  traverse(ast, {
    ExpressionStatement(path) {
      // Only handle top-level statements
      if (!path.parentPath.isProgram()) {
        return;
      }

      if (path.node.expression.type === "AssignmentExpression") {
        const left = path.node.expression.left;
        if (
          left.type === "MemberExpression" &&
          left.object.type === "Identifier" &&
          (exportsToRemove.includes(left.object.name) ||
            removedExportLocalNames.has(left.object.name))
        ) {
          markedForRemoval.add(path);
        }
      }
    },
  });

  if (markedForRemoval.size > 0 || exportsFiltered) {
    for (let path of markedForRemoval) {
      path.remove();
    }

    // Run dead code elimination on any newly unreferenced identifiers
    deadCodeElimination(ast, previouslyReferencedIdentifiers);
  }
};

function validateDestructuredExports(
  id: Babel.ArrayPattern | Babel.ObjectPattern,
  exportsToRemove: readonly string[],
) {
  if (id.type === "ArrayPattern") {
    for (let element of id.elements) {
      if (!element) {
        continue;
      }

      // [ foo ]
      if (
        element.type === "Identifier" &&
        exportsToRemove.includes(element.name)
      ) {
        throw invalidDestructureError(element.name);
      }

      // [ ...foo ]
      if (
        element.type === "RestElement" &&
        element.argument.type === "Identifier" &&
        exportsToRemove.includes(element.argument.name)
      ) {
        throw invalidDestructureError(element.argument.name);
      }

      // [ [...] ]
      // [ {...} ]
      if (element.type === "ArrayPattern" || element.type === "ObjectPattern") {
        validateDestructuredExports(element, exportsToRemove);
      }
    }
  }

  if (id.type === "ObjectPattern") {
    for (let property of id.properties) {
      if (!property) {
        continue;
      }

      if (
        property.type === "ObjectProperty" &&
        property.key.type === "Identifier"
      ) {
        // { foo }
        if (
          property.value.type === "Identifier" &&
          exportsToRemove.includes(property.value.name)
        ) {
          throw invalidDestructureError(property.value.name);
        }

        // { foo: [...] }
        // { foo: {...} }
        if (
          property.value.type === "ArrayPattern" ||
          property.value.type === "ObjectPattern"
        ) {
          validateDestructuredExports(property.value, exportsToRemove);
        }
      }

      // { ...foo }
      if (
        property.type === "RestElement" &&
        property.argument.type === "Identifier" &&
        exportsToRemove.includes(property.argument.name)
      ) {
        throw invalidDestructureError(property.argument.name);
      }
    }
  }
}

function invalidDestructureError(name: string) {
  return new Error(`Cannot remove destructured export "${name}"`);
}

// Point re-exports that can carry server code at a pruned client copy.
// Must run before removeExports, which deletes the specifiers this checks.
export const rewriteServerReExportSources = (
  ast: ParseResult<Babel.File>,
  serverExports: readonly string[],
  rewrite: (source: string) => string,
) => {
  // Collect by source so `export { default } from "./a"` is still rewritten
  // when `export { loader } from "./a"` sits next to it
  let serverSources = new Set<string>();
  traverse(ast, {
    ExportNamedDeclaration(path) {
      let node = path.node;
      if (!node.source) return;
      if (
        node.specifiers.some(
          (s) =>
            s.type === "ExportSpecifier" &&
            s.exported.type === "Identifier" &&
            serverExports.includes(s.exported.name),
        )
      ) {
        serverSources.add(node.source.value);
      }
    },
    // A star re-export can carry server exports too
    ExportAllDeclaration(path) {
      serverSources.add(path.node.source.value);
    },
  });

  traverse(ast, {
    ExportNamedDeclaration(path) {
      let node = path.node;
      if (!node.source) return;
      // Leave `export * as ns from "..."` alone since members of the
      // namespace object are not route exports
      if (node.specifiers.some((s) => s.type === "ExportNamespaceSpecifier")) {
        return;
      }
      if (serverSources.has(node.source.value)) {
        node.source.value = rewrite(node.source.value);
      }
    },
    ExportAllDeclaration(path) {
      path.node.source.value = rewrite(path.node.source.value);
    },
  });
};
