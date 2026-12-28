import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { loadDotenv } from "../vite/load-dotenv";

describe("loadDotenv", () => {
  let rootDirectory: string;
  let otherRootDirectory: string;
  let originalEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    rootDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "rr-dotenv-"));
    otherRootDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "rr-dotenv-"));
    originalEnv = { ...process.env };
  });

  afterEach(() => {
    process.env = originalEnv;
    fs.rmSync(rootDirectory, { recursive: true, force: true });
    fs.rmSync(otherRootDirectory, { recursive: true, force: true });
  });

  let load = (root = rootDirectory) =>
    loadDotenv({
      rootDirectory: root,
      viteUserConfig: {},
      mode: "development",
    });

  let writeEnv = (contents: string, root = rootDirectory) =>
    fs.writeFileSync(path.join(root, ".env"), contents);

  it("picks up edited and removed .env values when loaded again", async () => {
    // Vite's `loadEnv` writes `BROWSER` into `process.env` itself
    delete process.env.BROWSER;
    writeEnv("RR_DOTENV_TEST_A=old\nRR_DOTENV_TEST_B=removed\nBROWSER=old\n");
    await load();
    expect(process.env.RR_DOTENV_TEST_A).toBe("old");
    expect(process.env.RR_DOTENV_TEST_B).toBe("removed");
    expect(process.env.BROWSER).toBe("old");

    writeEnv("RR_DOTENV_TEST_A=new\nBROWSER=new\n");
    await load();
    expect(process.env.RR_DOTENV_TEST_A).toBe("new");
    expect(process.env.RR_DOTENV_TEST_B).toBeUndefined();
    expect(process.env.BROWSER).toBe("new");
  });

  it("keeps values loaded for another root", async () => {
    writeEnv("RR_DOTENV_TEST_A=a\n");
    writeEnv("RR_DOTENV_TEST_B=b\n", otherRootDirectory);
    await load();
    await load(otherRootDirectory);
    await load();
    expect(process.env.RR_DOTENV_TEST_A).toBe("a");
    expect(process.env.RR_DOTENV_TEST_B).toBe("b");
  });

  it("keeps real environment variables over .env values", async () => {
    process.env.RR_DOTENV_TEST_SHELL = "shell";
    writeEnv("RR_DOTENV_TEST_SHELL=file\n");
    await load();
    expect(process.env.RR_DOTENV_TEST_SHELL).toBe("shell");

    writeEnv("RR_DOTENV_TEST_SHELL=edited\n");
    await load();
    expect(process.env.RR_DOTENV_TEST_SHELL).toBe("shell");
  });
});
