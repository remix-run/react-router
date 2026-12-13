import fs from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import * as Path from "pathe";
import type * as Vite from "vite";

type RawTsconfig = {
  extends?: string | string[];
  compilerOptions?: {
    baseUrl?: string;
    paths?: Record<string, unknown>;
    outDir?: string;
  };
  include?: unknown[];
  exclude?: unknown[];
  files?: unknown[];
  references?: Array<{ path?: unknown }>;
};

export type ResolvedTsconfigPaths = {
  configPath: string;
  configDir: string;
  baseUrl?: string;
  pathsBasePath?: string;
  paths?: Record<string, string[]>;
  outDir?: string;
  include?: string[];
  exclude?: string[];
  files?: string[];
  references?: string[];
  configFiles: string[];
};

type TsconfigCaches = {
  raw: Map<string, RawTsconfig | null>;
  resolved: Map<string, ResolvedTsconfigPaths | null>;
};

type CompiledPathMatcher =
  | { exact: true; pattern: string; targets: string[] }
  | {
      exact: false;
      prefix: string;
      suffix: string;
      targets: string[];
    };

const compiledMatchersCache = new WeakMap<
  ResolvedTsconfigPaths,
  CompiledPathMatcher[]
>();

const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z\d+\-.]*:/;

/**
 * Parses JSON with Comments (JSONC) and trailing commas, as used in
 * `tsconfig.json` / `jsconfig.json`.
 */
export function parseJsonc(text: string): unknown {
  let input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  // Pass 1: Strip single-line (//) and multi-line (/* */) comments outside strings.
  let withoutComments = "";
  let inString = false;
  for (let i = 0; i < input.length; i++) {
    let ch = input[i];
    if (inString) {
      withoutComments += ch;
      if (ch === "\\" && i + 1 < input.length) {
        withoutComments += input[++i];
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      withoutComments += ch;
      continue;
    }

    if (ch === "/" && input[i + 1] === "/") {
      i += 2;
      while (i < input.length && input[i] !== "\n") {
        i++;
      }
      if (i < input.length) {
        withoutComments += "\n";
      }
      continue;
    }

    if (ch === "/" && input[i + 1] === "*") {
      i += 2;
      while (i < input.length && !(input[i] === "*" && input[i + 1] === "/")) {
        i++;
      }
      i++; // advance past '/'
      continue;
    }

    withoutComments += ch;
  }

  // Pass 2: Strip trailing commas before `}` or `]` outside strings.
  let cleaned = "";
  inString = false;
  for (let i = 0; i < withoutComments.length; i++) {
    let ch = withoutComments[i];
    if (inString) {
      cleaned += ch;
      if (ch === "\\" && i + 1 < withoutComments.length) {
        cleaned += withoutComments[++i];
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }

    if (ch === ",") {
      let j = i + 1;
      while (
        j < withoutComments.length &&
        (withoutComments[j] === " " ||
          withoutComments[j] === "\t" ||
          withoutComments[j] === "\r" ||
          withoutComments[j] === "\n")
      ) {
        j++;
      }
      if (withoutComments[j] === "}" || withoutComments[j] === "]") {
        continue;
      }
    }

    cleaned += ch;
  }

  return JSON.parse(cleaned);
}

function isFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const CONFIG_DIR_PLACEHOLDER =
  // eslint-disable-next-line no-template-curly-in-string
  "${configDir}";

function substituteConfigDir(value: string, leafConfigDir: string): string {
  return value.replaceAll(CONFIG_DIR_PLACEHOLDER, leafConfigDir);
}

function readRawTsconfig(
  configPath: string,
  rawCache: Map<string, RawTsconfig | null>,
): RawTsconfig | null {
  if (rawCache.has(configPath)) {
    return rawCache.get(configPath) ?? null;
  }

  let parsed: RawTsconfig | null = null;
  try {
    let content = fs.readFileSync(configPath, "utf8");
    let raw = parseJsonc(content);
    if (isPlainObject(raw)) {
      parsed = raw as RawTsconfig;
    }
  } catch {
    parsed = null;
  }

  rawCache.set(configPath, parsed);
  return parsed;
}

function resolveExtendsPath(
  specifier: string,
  fromConfigPath: string,
): string | undefined {
  if (specifier.startsWith(".") || Path.isAbsolute(specifier)) {
    let candidate = Path.resolve(Path.dirname(fromConfigPath), specifier);
    for (let file of [
      candidate,
      `${candidate}.json`,
      Path.join(candidate, "tsconfig.json"),
    ]) {
      if (isFile(file)) {
        return Path.normalize(file);
      }
    }
    return undefined;
  }

  let req: NodeRequire;
  try {
    req = createRequire(fromConfigPath);
  } catch {
    return undefined;
  }

  for (let candidate of [
    specifier,
    `${specifier}.json`,
    `${specifier}/tsconfig.json`,
  ]) {
    try {
      let resolved = Path.normalize(req.resolve(candidate));
      if (isFile(resolved)) {
        return resolved;
      }
    } catch {
      // Try next candidate
    }
  }

  return undefined;
}

function resolveReferencePath(
  refPath: string,
  configDir: string,
): string | undefined {
  let candidate = Path.resolve(configDir, refPath);
  for (let file of [
    candidate,
    Path.join(candidate, "tsconfig.json"),
    `${candidate}.json`,
  ]) {
    if (isFile(file)) {
      return Path.normalize(file);
    }
  }
  return undefined;
}

function resolveConfigPattern(
  pattern: string,
  configDir: string,
  leafConfigDir: string,
): string {
  return Path.normalize(
    Path.resolve(configDir, substituteConfigDir(pattern, leafConfigDir)),
  );
}

type MergedConfigFields = {
  baseUrl?: string;
  pathsBasePath?: string;
  paths?: Record<string, string[]>;
  outDir?: string;
  include?: string[];
  exclude?: string[];
  files?: string[];
  configFiles: Set<string>;
};

function loadTsconfigChain(
  currentPath: string,
  leafConfigDir: string,
  visited: Set<string>,
  rawCache: Map<string, RawTsconfig | null>,
): MergedConfigFields | null {
  if (visited.has(currentPath)) {
    return null;
  }
  visited.add(currentPath);

  let raw = readRawTsconfig(currentPath, rawCache);
  if (!raw) {
    return null;
  }

  let result: MergedConfigFields = {
    configFiles: new Set([currentPath]),
  };

  if (raw.extends !== undefined) {
    let extendsList = Array.isArray(raw.extends) ? raw.extends : [raw.extends];
    for (let ext of extendsList) {
      if (typeof ext !== "string") continue;
      let parentPath = resolveExtendsPath(ext, currentPath);
      if (!parentPath) continue;
      result.configFiles.add(parentPath);
      let parent = loadTsconfigChain(
        parentPath,
        leafConfigDir,
        new Set(visited),
        rawCache,
      );
      if (!parent) continue;

      for (let file of parent.configFiles) {
        result.configFiles.add(file);
      }
      if (parent.baseUrl !== undefined) result.baseUrl = parent.baseUrl;
      if (parent.paths !== undefined) {
        result.paths = parent.paths;
        result.pathsBasePath = parent.pathsBasePath;
      }
      if (parent.outDir !== undefined) result.outDir = parent.outDir;
      if (parent.include !== undefined) result.include = parent.include;
      if (parent.exclude !== undefined) result.exclude = parent.exclude;
      if (parent.files !== undefined) result.files = parent.files;
    }
  }

  let currentDir = Path.dirname(currentPath);
  let compilerOptions = isPlainObject(raw.compilerOptions)
    ? raw.compilerOptions
    : undefined;

  if (compilerOptions) {
    if (typeof compilerOptions.baseUrl === "string") {
      result.baseUrl = Path.normalize(
        Path.resolve(
          currentDir,
          substituteConfigDir(compilerOptions.baseUrl, leafConfigDir),
        ),
      );
    }

    if (isPlainObject(compilerOptions.paths)) {
      let normalizedPaths: Record<string, string[]> = {};
      for (let [pattern, targets] of Object.entries(compilerOptions.paths)) {
        if (!Array.isArray(targets)) continue;
        let validTargets = targets
          .filter(isString)
          .map((target) => substituteConfigDir(target, leafConfigDir));
        if (validTargets.length > 0) {
          normalizedPaths[pattern] = validTargets;
        }
      }
      result.paths = normalizedPaths;
      result.pathsBasePath = currentDir;
    }

    if (typeof compilerOptions.outDir === "string") {
      result.outDir = Path.normalize(
        Path.resolve(
          currentDir,
          substituteConfigDir(compilerOptions.outDir, leafConfigDir),
        ),
      );
    }
  }

  if (Array.isArray(raw.include)) {
    result.include = raw.include
      .filter(isString)
      .map((pattern) =>
        resolveConfigPattern(pattern, currentDir, leafConfigDir),
      );
  }

  if (Array.isArray(raw.exclude)) {
    result.exclude = raw.exclude
      .filter(isString)
      .map((pattern) =>
        resolveConfigPattern(pattern, currentDir, leafConfigDir),
      );
  }

  if (Array.isArray(raw.files)) {
    result.files = raw.files
      .filter(isString)
      .map((file) => resolveConfigPattern(file, currentDir, leafConfigDir));
  }

  return result;
}

/**
 * Loads and resolves a `tsconfig.json` / `jsconfig.json` file including
 * `extends`, `${configDir}`, `baseUrl`, `paths`, and `references`.
 */
export function loadTsconfig(
  configPath: string,
  caches: TsconfigCaches = { raw: new Map(), resolved: new Map() },
): ResolvedTsconfigPaths | null {
  let normalizedPath = Path.normalize(Path.resolve(configPath));
  if (caches.resolved.has(normalizedPath)) {
    return caches.resolved.get(normalizedPath) ?? null;
  }

  let configDir = Path.dirname(normalizedPath);
  let merged = loadTsconfigChain(
    normalizedPath,
    configDir,
    new Set(),
    caches.raw,
  );
  if (!merged) {
    caches.resolved.set(normalizedPath, null);
    return null;
  }

  let raw = readRawTsconfig(normalizedPath, caches.raw);
  let references: string[] | undefined;
  if (Array.isArray(raw?.references)) {
    let resolvedRefs: string[] = [];
    for (let ref of raw.references) {
      if (isPlainObject(ref) && typeof ref.path === "string") {
        let resolvedRef = resolveReferencePath(ref.path, configDir);
        if (resolvedRef) {
          resolvedRefs.push(resolvedRef);
        }
      }
    }
    if (resolvedRefs.length > 0) {
      references = resolvedRefs;
    }
  }

  let resolved: ResolvedTsconfigPaths = {
    configPath: normalizedPath,
    configDir,
    baseUrl: merged.baseUrl,
    pathsBasePath: merged.pathsBasePath,
    paths: merged.paths,
    outDir: merged.outDir,
    include: merged.include,
    exclude: merged.exclude,
    files: merged.files,
    references,
    configFiles: Array.from(merged.configFiles),
  };

  caches.resolved.set(normalizedPath, resolved);
  return resolved;
}

/**
 * Walks up from `startDir` to find the nearest `tsconfig.json` or
 * `jsconfig.json`, stopping at the filesystem root or a `node_modules`
 * boundary.
 */
export function findNearestTsconfig(startDir: string): string | undefined {
  let currentDir = Path.normalize(Path.resolve(startDir));
  let { root } = Path.parse(currentDir);

  while (true) {
    if (Path.basename(currentDir) === "node_modules") {
      return undefined;
    }

    for (let filename of ["tsconfig.json", "jsconfig.json"]) {
      let candidate = Path.join(currentDir, filename);
      if (isFile(candidate)) {
        return Path.normalize(candidate);
      }
    }

    let parentDir = Path.dirname(currentDir);
    if (currentDir === root || parentDir === currentDir) {
      return undefined;
    }
    currentDir = parentDir;
  }
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compileTsconfigGlob(pattern: string): RegExp {
  let normalized = Path.normalize(pattern).replace(/\/+$/, "");
  let hasWildcard = normalized.includes("*") || normalized.includes("?");

  if (!hasWildcard) {
    let escaped = escapeRegExp(normalized);
    return new RegExp(`^${escaped}(?:/.*)?$`);
  }

  let regexStr = "^";
  for (let i = 0; i < normalized.length; i++) {
    let ch = normalized[i];
    if (ch === "*") {
      if (normalized[i + 1] === "*") {
        if (normalized[i + 2] === "/") {
          regexStr += "(?:.*/)?";
          i += 2;
        } else {
          regexStr += ".*";
          i += 1;
        }
      } else {
        regexStr += "[^/]*";
      }
    } else if (ch === "?") {
      regexStr += "[^/]";
    } else {
      regexStr += escapeRegExp(ch);
    }
  }
  regexStr += "$";
  return new RegExp(regexStr);
}

/**
 * Checks whether a file path is matched by a tsconfig's `files` / `include` /
 * `exclude` configuration.
 */
export function isFileIncludedInTsconfig(
  filePath: string,
  config: ResolvedTsconfigPaths,
): boolean {
  let normalizedFile = Path.normalize(filePath.replace(/[?#].*$/, ""));

  // Explicit `files` entries always match, even if `exclude` would exclude them.
  if (config.files !== undefined) {
    if (config.files.includes(normalizedFile)) {
      return true;
    }
    if (config.include === undefined) {
      return false;
    }
  }

  let includePatterns = config.include ?? [Path.join(config.configDir, "**/*")];
  let included = includePatterns.some((pattern) =>
    compileTsconfigGlob(pattern).test(normalizedFile),
  );
  if (!included) {
    return false;
  }

  let excludePatterns = [
    ...(config.exclude ?? [
      Path.join(config.configDir, "**/node_modules"),
      Path.join(config.configDir, "**/bower_components"),
      Path.join(config.configDir, "**/jspm_packages"),
    ]),
    ...(config.outDir ? [config.outDir] : []),
  ];

  let excluded = excludePatterns.some((pattern) =>
    compileTsconfigGlob(pattern).test(normalizedFile),
  );
  return !excluded;
}

function getCompiledMatchers(
  config: ResolvedTsconfigPaths,
): CompiledPathMatcher[] {
  let cached = compiledMatchersCache.get(config);
  if (cached) {
    return cached;
  }

  let exactMatchers: CompiledPathMatcher[] = [];
  let wildcardMatchers: Array<Extract<CompiledPathMatcher, { exact: false }>> =
    [];

  for (let [pattern, targets] of Object.entries(config.paths ?? {})) {
    let starIndex = pattern.indexOf("*");
    if (starIndex === -1) {
      exactMatchers.push({ exact: true, pattern, targets });
    } else if (pattern.indexOf("*", starIndex + 1) === -1) {
      wildcardMatchers.push({
        exact: false,
        prefix: pattern.slice(0, starIndex),
        suffix: pattern.slice(starIndex + 1),
        targets,
      });
    }
    // TypeScript ignores patterns containing more than one `*`.
  }

  // Match TypeScript's longest-prefix precedence for wildcard patterns.
  wildcardMatchers.sort(
    (a, b) =>
      b.prefix.length - a.prefix.length || b.suffix.length - a.suffix.length,
  );

  let matchers = [...exactMatchers, ...wildcardMatchers];
  compiledMatchersCache.set(config, matchers);
  return matchers;
}

/**
 * Computes candidate absolute paths for a module specifier according to a
 * resolved tsconfig's `paths` and `baseUrl` settings.
 */
export function resolveTsconfigPathCandidates(
  specifier: string,
  config: ResolvedTsconfigPaths,
): string[] {
  let candidates: string[] = [];
  let seen = new Set<string>();

  let addCandidate = (candidate: string) => {
    let normalized = Path.normalize(candidate);
    if (!seen.has(normalized)) {
      seen.add(normalized);
      candidates.push(normalized);
    }
  };

  if (config.paths) {
    let base = config.baseUrl ?? config.pathsBasePath ?? config.configDir;
    let matchers = getCompiledMatchers(config);

    // TypeScript selects the single highest-priority matching pattern.
    for (let matcher of matchers) {
      if (matcher.exact) {
        if (specifier === matcher.pattern) {
          for (let target of matcher.targets) {
            addCandidate(Path.resolve(base, target));
          }
          break;
        }
      } else if (
        specifier.length > matcher.prefix.length + matcher.suffix.length &&
        specifier.startsWith(matcher.prefix) &&
        specifier.endsWith(matcher.suffix)
      ) {
        let matched = specifier.slice(
          matcher.prefix.length,
          specifier.length - matcher.suffix.length,
        );
        for (let target of matcher.targets) {
          let substituted = target.includes("*")
            ? target.replace("*", matched)
            : target;
          addCandidate(Path.resolve(base, substituted));
        }
        break;
      }
    }
  }

  if (
    config.baseUrl &&
    !specifier.startsWith("#") &&
    !isBuiltin(specifier) &&
    !URL_SCHEME_RE.test(specifier)
  ) {
    addCandidate(Path.resolve(config.baseUrl, specifier));
  }

  return candidates;
}

function splitSpecifierSuffix(id: string): [bareId: string, suffix: string] {
  let queryIndex = id.indexOf("?");
  // `#` at index 0 is a package.json subpath import (e.g. `#utils`), not a hash.
  let hashIndex = id.indexOf("#", 1);

  let splitIndex = -1;
  if (queryIndex !== -1 && hashIndex !== -1) {
    splitIndex = Math.min(queryIndex, hashIndex);
  } else if (queryIndex !== -1) {
    splitIndex = queryIndex;
  } else if (hashIndex !== -1) {
    splitIndex = hashIndex;
  }

  if (splitIndex === -1) {
    return [id, ""];
  }
  return [id.slice(0, splitIndex), id.slice(splitIndex)];
}

/**
 * Creates a Vite plugin that resolves `tsconfig.json` / `jsconfig.json` path
 * aliases (`compilerOptions.paths` and `compilerOptions.baseUrl`) for the
 * internal config loader dev server.
 */
export function createTsconfigPathsPlugin(): {
  plugin: Vite.Plugin;
  clearCache: () => void;
  getLoadedConfigFiles: () => Set<string>;
} {
  let caches: TsconfigCaches = {
    raw: new Map(),
    resolved: new Map(),
  };
  let nearestCache = new Map<string, string | null>();
  let loadedConfigFiles = new Set<string>();

  let recordConfigFiles = (config: ResolvedTsconfigPaths) => {
    for (let file of config.configFiles) {
      loadedConfigFiles.add(file);
    }
  };

  let getNearestConfigPath = (dir: string): string | null => {
    if (nearestCache.has(dir)) {
      return nearestCache.get(dir) ?? null;
    }
    let found = findNearestTsconfig(dir) ?? null;
    nearestCache.set(dir, found);
    return found;
  };

  let collectReferencedConfigs = (
    rootConfig: ResolvedTsconfigPaths,
    importerFile: string,
    visited: Set<string>,
  ): ResolvedTsconfigPaths[] => {
    let matches: ResolvedTsconfigPaths[] = [];
    for (let refPath of rootConfig.references ?? []) {
      if (visited.has(refPath)) continue;
      visited.add(refPath);
      loadedConfigFiles.add(refPath);

      let refConfig = loadTsconfig(refPath, caches);
      if (!refConfig) continue;
      recordConfigFiles(refConfig);

      if (isFileIncludedInTsconfig(importerFile, refConfig)) {
        matches.push(refConfig);
      }

      if (refConfig.references?.length) {
        matches.push(
          ...collectReferencedConfigs(refConfig, importerFile, visited),
        );
      }
    }
    return matches;
  };

  let getApplicableConfigs = (
    importerFile: string,
  ): ResolvedTsconfigPaths[] => {
    let nearestPath = getNearestConfigPath(Path.dirname(importerFile));
    if (!nearestPath) {
      return [];
    }
    loadedConfigFiles.add(nearestPath);

    let rootConfig = loadTsconfig(nearestPath, caches);
    if (!rootConfig) {
      return [];
    }
    recordConfigFiles(rootConfig);

    let hasOwnAliases = Boolean(rootConfig.paths || rootConfig.baseUrl);
    if (!rootConfig.references?.length) {
      return hasOwnAliases ? [rootConfig] : [];
    }

    let rootIncluded = isFileIncludedInTsconfig(importerFile, rootConfig);
    let referencedMatches = collectReferencedConfigs(
      rootConfig,
      importerFile,
      new Set([rootConfig.configPath]),
    );

    let applicable: ResolvedTsconfigPaths[] = [];
    if (rootIncluded && hasOwnAliases) {
      applicable.push(rootConfig);
    }
    for (let refConfig of referencedMatches) {
      if (refConfig.paths || refConfig.baseUrl) {
        applicable.push(refConfig);
      }
    }
    // If no referenced config matched (e.g. a config file outside `include`),
    // fall back to the nearest tsconfig when it defines aliases.
    if (applicable.length === 0 && hasOwnAliases) {
      applicable.push(rootConfig);
    }

    return applicable;
  };

  let plugin: Vite.Plugin = {
    name: "react-router:tsconfig-paths",
    enforce: "pre",
    async resolveId(id, importer, options) {
      if (
        !importer ||
        id.startsWith("\0") ||
        id.startsWith(".") ||
        Path.isAbsolute(id) ||
        isBuiltin(id) ||
        URL_SCHEME_RE.test(id)
      ) {
        return null;
      }

      let importerFile = Path.normalize(importer.replace(/[?#].*$/, ""));
      if (importerFile.includes("/node_modules/")) {
        return null;
      }

      let applicableConfigs = getApplicableConfigs(importerFile);
      if (applicableConfigs.length === 0) {
        return null;
      }

      let [bareId, suffix] = splitSpecifierSuffix(id);
      let resolveOptions = { ...options, skipSelf: true };

      for (let config of applicableConfigs) {
        let candidates = resolveTsconfigPathCandidates(bareId, config);
        for (let candidate of candidates) {
          let resolved = await this.resolve(
            candidate + suffix,
            importer,
            resolveOptions,
          );
          if (resolved && !resolved.external) {
            return resolved;
          }
        }
      }

      return null;
    },
  };

  return {
    plugin,
    clearCache: () => {
      caches.raw.clear();
      caches.resolved.clear();
      nearestCache.clear();
      loadedConfigFiles.clear();
    },
    getLoadedConfigFiles: () => new Set(loadedConfigFiles),
  };
}
