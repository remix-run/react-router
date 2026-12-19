import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { getDirectoryFilesRecursive } from "../utils";

describe("getDirectoryFilesRecursive", () => {
  it("ignores .git and node_modules directories entirely", async () => {
    let dir = await mkdtemp(path.join(tmpdir(), "create-react-router-"));
    try {
      await mkdir(path.join(dir, ".git", "objects"), { recursive: true });
      await writeFile(path.join(dir, ".git", "config"), "");
      await mkdir(path.join(dir, "node_modules", "pkg"), { recursive: true });
      await writeFile(path.join(dir, "node_modules", "pkg", "index.js"), "");
      await mkdir(path.join(dir, "packages", "foo", "node_modules", "pkg"), {
        recursive: true,
      });
      await writeFile(
        path.join(dir, "packages", "foo", "node_modules", "pkg", "index.js"),
        "",
      );
      await mkdir(path.join(dir, "src"), { recursive: true });
      await writeFile(path.join(dir, "src", "app.ts"), "");
      await writeFile(path.join(dir, "package.json"), "{}");

      let files = await getDirectoryFilesRecursive(dir);

      expect(files).not.toContain(".git");
      expect(files).not.toContain("node_modules");
      expect(files).toContain("package.json");
      expect(files).toContain(path.join("src", "app.ts"));
      // Only the top-level directories are skipped when copying a template,
      // so a nested node_modules can still collide and stays listed.
      expect(files).toContain(
        path.join("packages", "foo", "node_modules", "pkg", "index.js"),
      );
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
  });
});
