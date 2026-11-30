import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { loadDotenv } from "../vite/load-dotenv";

describe("loadDotenv", () => {
  let rootDirectory: string;
  let originalEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    rootDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "rr-dotenv-"));
    originalEnv = { ...process.env };
  });

  afterEach(() => {
    process.env = originalEnv;
    fs.rmSync(rootDirectory, { recursive: true, force: true });
  });

  let load = () =>
    loadDotenv({ rootDirectory, viteUserConfig: {}, mode: "development" });

  let writeEnv = (contents: string) =>
    fs.writeFileSync(path.join(rootDirectory, ".env"), contents);

  it("picks up edited and removed .env values when loaded again", async () => {
    writeEnv("RR_DOTENV_TEST_A=old\nRR_DOTENV_TEST_B=removed\n");
    await load();
    expect(process.env.RR_DOTENV_TEST_A).toBe("old");
    expect(process.env.RR_DOTENV_TEST_B).toBe("removed");

    writeEnv("RR_DOTENV_TEST_A=new\n");
    await load();
    expect(process.env.RR_DOTENV_TEST_A).toBe("new");
    expect(process.env.RR_DOTENV_TEST_B).toBeUndefined();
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
