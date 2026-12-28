import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { spawnSync } from "node:child_process";
import url from "node:url";

const require = createRequire(import.meta.url);
const __dirname = url.fileURLToPath(new URL(".", import.meta.url));
const integrationDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(integrationDir, "..");
const weightsPath = path.join(__dirname, "shard-weights.json");

const DEFAULT_WEIGHT = 10;

function parseArgs(argv) {
  let shardArg = null;
  let dryRun = false;
  let browserOnly = false;
  let passthrough = [];

  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i];
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--browser-only") {
      browserOnly = true;
    } else if (arg === "--shard") {
      shardArg = argv[++i];
    } else if (arg.startsWith("--shard=")) {
      shardArg = arg.slice("--shard=".length);
    } else {
      passthrough.push(arg);
    }
  }

  if (!shardArg || !/^\d+\/\d+$/.test(shardArg)) {
    throw new Error(
      `Expected --shard=<index>/<total> (1-indexed), got: ${shardArg}`,
    );
  }

  let [index, total] = shardArg.split("/").map(Number);
  if (index < 1 || index > total) {
    throw new Error(`Invalid shard ${index}/${total}`);
  }

  return { index, total, dryRun, browserOnly, passthrough };
}

function usesBrowser(file) {
  let src = readFileSync(path.join(integrationDir, file), "utf8");
  return (
    /\bpage\b/.test(src) ||
    /PlaywrightFixture/.test(src) ||
    /\bbrowser\b/.test(src)
  );
}

function discoverTestFiles(browserOnly) {
  let files = globSync("**/*-test.ts", {
    cwd: integrationDir,
    exclude: ["helpers/**", "node_modules/**"],
  });
  let normalized = files.map((f) => f.split(path.sep).join("/")).sort();
  return browserOnly ? normalized.filter(usesBrowser) : normalized;
}

function assignShards(files, weights, total) {
  let buckets = Array.from({ length: total }, () => ({
    weight: 0,
    files: [],
  }));

  let weighted = files
    .map((file) => ({
      file,
      weight: weights[file] ?? DEFAULT_WEIGHT,
    }))
    .sort((a, b) => b.weight - a.weight || a.file.localeCompare(b.file));

  for (let entry of weighted) {
    let lightest = buckets[0];
    for (let i = 1; i < buckets.length; i++) {
      if (buckets[i].weight < lightest.weight) {
        lightest = buckets[i];
      }
    }
    lightest.files.push(entry.file);
    lightest.weight += entry.weight;
  }

  let assignedCount = buckets.reduce((sum, b) => sum + b.files.length, 0);
  if (assignedCount !== files.length) {
    throw new Error(
      `Shard assignment mismatch: ${assignedCount} !== ${files.length}`,
    );
  }

  return buckets;
}

let { index, total, dryRun, browserOnly, passthrough } = parseArgs(
  process.argv.slice(2),
);
let weights = JSON.parse(readFileSync(weightsPath, "utf8"));
let allFiles = discoverTestFiles(browserOnly);
let buckets = assignShards(allFiles, weights, total);
let bucket = buckets[index - 1];

console.log(
  `Shard ${index}/${total}: ${bucket.files.length}/${allFiles.length} test files (est. ${bucket.weight}s worker-time)`,
);

if (dryRun) {
  for (let i = 0; i < buckets.length; i++) {
    console.log(
      `  Shard ${i + 1}/${total}: ${buckets[i].files.length} files, est. ${buckets[i].weight}s`,
    );
  }
  process.exit(0);
}

let targetFiles = bucket.files.map((f) => `integration/${f}`);
let playwrightCli = path.join(
  path.dirname(require.resolve("@playwright/test/package.json")),
  "cli.js",
);
let result = spawnSync(
  process.execPath,
  [
    playwrightCli,
    "test",
    "--config",
    "./integration/playwright.config.ts",
    ...passthrough,
    ...targetFiles,
  ],
  {
    cwd: repoRoot,
    stdio: "inherit",
  },
);

if (result.error) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 1);
