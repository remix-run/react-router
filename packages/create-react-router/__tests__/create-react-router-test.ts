import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { execFileSync, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stripVTControlCharacters as stripAnsi } from "node:util";
import semver from "semver";

import { jestTimeout } from "./setupAfterEnv";
import { server } from "./msw";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const nodeRequire = createRequire(import.meta.url);
const actualChildProcess = nodeRequire(
  "node:child_process",
) as typeof import("node:child_process");
const mockedSpawn = jest.fn(actualChildProcess.spawn);
const REPO_ROOT = path.resolve(__dirname, "../../..");
const BUILT_CLI = path.resolve(__dirname, "../dist/cli.js");

(jest as any).unstable_mockModule("node:child_process", () => ({
  ...actualChildProcess,
  spawn: mockedSpawn,
}));

let createReactRouter: typeof import("../index").createReactRouter;

beforeAll(async () => {
  ({ createReactRouter } = await import("../index"));
  server.listen({ onUnhandledRequest: "error" });
});
afterAll(() => server.close());

const DOWN = "\x1B\x5B\x42";
const ENTER = "\x0D";
let builtCliPromise: Promise<string> | undefined;

const TEMP_DIR = path.join(
  realpathSync(tmpdir()),
  `react-router-tests-${Math.random().toString(32).slice(2)}`,
);
function maskTempDir(string: string) {
  return string.replace(TEMP_DIR, "<TEMP_DIR>");
}

jest.setTimeout(30_000);
beforeAll(async () => {
  await rm(TEMP_DIR, { force: true, recursive: true });
  await mkdir(TEMP_DIR, { recursive: true });
});

afterAll(async () => {
  await rm(TEMP_DIR, { force: true, recursive: true });
});

describe("create-react-router CLI", () => {
  let tempDirs = new Set<string>();

  beforeEach(() => {
    jest.clearAllMocks();
    mockedSpawn.mockImplementation(actualChildProcess.spawn);
  });

  afterEach(async () => {
    for (let dir of tempDirs) {
      await rm(dir, { force: true, recursive: true });
    }
    tempDirs = new Set<string>();
  });

  function mockSpawnSuccess() {
    mockedSpawn.mockImplementation(() => {
      let child = new EventEmitter();
      process.nextTick(() => child.emit("exit", 0, null));
      return child as ReturnType<typeof spawn>;
    });
  }

  function getProjectDir(name: string) {
    let tmpDir = path.join(TEMP_DIR, name);
    tempDirs.add(tmpDir);
    return tmpDir;
  }

  it("supports the --help flag", async () => {
    let { stdout } = await execCreateReactRouter({
      args: ["--help"],
    });
    expect(stdout.trim()).toMatchInlineSnapshot(`
     "create-react-router  

     Usage:

     $ create-react-router <projectDir> <...options>

     Values:

     projectDir          The React Router project directory

     Options:

     --help, -h          Print this help message and exit
     --version, -V       Print the CLI version and exit
     --no-color          Disable ANSI colors in console output
     --no-motion         Disable animations in console output

     --template <name>   The project template to use
     --[no-]install      Whether or not to install dependencies after creation
     --package-manager   The package manager to use
     --show-install-output   Whether to show the output of the install process
     --[no-]agent-skills Whether or not to include the React Router agent skill
     --[no-]git-init     Whether or not to initialize a Git repository
     --yes, -y           Skip all option prompts and run setup
     --react-router-version, -v     The version of React Router to use

     Creating a new project:

     React Router projects are created from templates. A template can be:

     - a GitHub repo shorthand, :username/:repo or :username/:repo/:directory
     - the URL of a GitHub repo (or directory within it)
     - the URL of a tarball
     - a file path to a directory of files
     - a file path to a tarball

     $ create-react-router my-app --template remix-run/react-router/templates/basic
     $ create-react-router my-app --template remix-run/react-router/examples/basic
     $ create-react-router my-app --template :username/:repo
     $ create-react-router my-app --template :username/:repo/:directory
     $ create-react-router my-app --template https://github.com/:username/:repo
     $ create-react-router my-app --template https://github.com/:username/:repo/tree/:branch
     $ create-react-router my-app --template https://github.com/:username/:repo/tree/:branch/:directory
     $ create-react-router my-app --template https://github.com/:username/:repo/archive/refs/tags/:tag.tar.gz
     $ create-react-router my-app --template https://example.com/template.tar.gz
     $ create-react-router my-app --template ./path/to/template
     $ create-react-router my-app --template ./path/to/template.tar.gz

     To create a new project from a template in a private GitHub repo,
     pass the \`token\` flag with a personal access token with access
     to that repo."
    `);
  });

  it("supports the --version flag", async () => {
    let { stdout } = await execCreateReactRouter({
      args: ["--version"],
    });
    expect(!!semver.valid(stdout.trim())).toBe(true);
  });

  it("supports short aliases", async () => {
    let [{ stdout: helpOutput }, { stdout: versionOutput }] = await Promise.all(
      [
        execCreateReactRouter({ args: ["-h"] }),
        execCreateReactRouter({ args: ["-V"] }),
      ],
    );

    expect(helpOutput).toContain("Usage:");
    expect(!!semver.valid(versionOutput.trim())).toBe(true);
  });

  it("allows you to go through the prompts", async () => {
    let projectDir = getProjectDir("prompts");

    let { status, stderr } = await execCreateReactRouter({
      args: [],
      interactions: [
        {
          question: /where.*create.*project/i,
          type: [projectDir, ENTER],
        },
        {
          question: /init.*git/i,
          type: ["n"],
        },
        {
          question: /install dependencies/i,
          type: ["n"],
        },
        {
          question: /agent skill/i,
          type: ["y"],
        },
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
    expect(
      JSON.parse(readFileSync(path.join(projectDir, "package.json"), "utf8"))
        .name,
    ).toBe("prompts");
  });

  it("succeeds when the initial Git commit fails", async () => {
    let projectDir = getProjectDir("git-commit-failure");
    let gitConfig = path.join(TEMP_DIR, "no-identity-gitconfig");
    // Without an identity, git may still guess one from the hostname (e.g.
    // macOS `*.local` hostnames), so forbid guessing to make the commit fail.
    writeFileSync(gitConfig, "[user]\n\tuseConfigOnly = true\n");

    let { status, stderr } = await execCreateReactRouter({
      args: [projectDir, "--no-install", "--no-agent-skills", "--git-init"],
      interactive: false,
      env: {
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: gitConfig,
      },
    });

    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, ".git"))).toBeTruthy();
    expect(stderr).toContain(
      "Git initialized, but the initial add/commit failed.",
    );
    expect(() =>
      execFileSync("git", ["rev-parse", "--verify", "HEAD"], {
        cwd: projectDir,
        stdio: "ignore",
      }),
    ).toThrow();
  });

  it.each(["relative", "trailing-separator", "absolute", "current"])(
    "uses the directory basename for a %s project path",
    async (kind) => {
      let projectDir = getProjectDir(`project-name-${kind}`);
      let cwd = TEMP_DIR;
      let argument = projectDir;
      if (kind === "relative") {
        argument = path.relative(cwd, projectDir);
      } else if (kind === "trailing-separator") {
        argument = `.${path.sep}${path.relative(cwd, projectDir)}${path.sep}`;
      } else if (kind === "current") {
        mkdirSync(projectDir);
        cwd = projectDir;
        argument = ".";
      }

      let { status, stderr } = await execCreateReactRouter({
        args: [argument, "--no-install", "--no-git-init", "--no-agent-skills"],
        interactive: false,
        cwd,
      });

      expect(stderr.trim()).toBeFalsy();
      expect(status).toBe(0);
      expect(
        JSON.parse(readFileSync(path.join(projectDir, "package.json"), "utf8"))
          .name,
      ).toBe(path.basename(projectDir));
    },
  );

  it("supports the --yes flag", async () => {
    let projectDir = getProjectDir("yes");

    let { status, stderr } = await execCreateReactRouter({
      args: [projectDir, "--yes", "--no-git-init", "--no-install"],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
    expect(
      existsSync(path.join(projectDir, ".agents/skills/react-router/SKILL.md")),
    ).toBeTruthy();
  });

  it("ignores unknown flags", async () => {
    let projectDir = getProjectDir("unknown-flags");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--future-flag",
        "--yes",
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
  });

  it("supports the --no-agent-skills flag", async () => {
    let projectDir = getProjectDir("no-agent-skills");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--yes",
        "--no-agent-skills",
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(
      existsSync(path.join(projectDir, ".agents/skills/react-router/SKILL.md")),
    ).toBeFalsy();
  });

  it("errors when project directory isn't provided when shell isn't interactive", async () => {
    let projectDir = getProjectDir("non-interactive-no-project-dir");

    let { status, stderr } = await execCreateReactRouter({
      args: ["--no-install"],
      interactive: false,
    });

    expect(stderr.trim()).toMatchInlineSnapshot(
      `"▲  Oh no! No project directory provided"`,
    );
    expect(status).toBe(1);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeFalsy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeFalsy();
  });

  it("works for GitHub username/repo combo", async () => {
    let projectDir = getProjectDir("github-username-repo");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        "react-router-fake-tester-username/react-router-fake-tester-repo",
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
  });

  it("works for GitHub username/repo/path combo", async () => {
    let projectDir = getProjectDir("github-username-repo-path");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        "fake-react-router-tester/nested-dir/stack",
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
  });

  it("works for GitHub username/repo/path combo (when dots exist in folder)", async () => {
    let projectDir = getProjectDir("github-username-repo-path-dots");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        "fake-react-router-tester/nested-dir/folder.with.dots",
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
  });

  it("fails for GitHub username/repo/path combo when path doesn't exist", async () => {
    let projectDir = getProjectDir("github-username-repo-path-missing");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        "fake-react-router-tester/nested-dir/this/path/does/not/exist",
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toMatchInlineSnapshot(
      `"▲  Oh no! The path "this/path/does/not/exist" was not found in this GitHub repo."`,
    );
    expect(status).toBe(1);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeFalsy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeFalsy();
  });

  it("fails for private GitHub username/repo combo without a token", async () => {
    let projectDir = getProjectDir("private-repo-no-token");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        "private-org/private-repo",
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toMatchInlineSnapshot(
      `"▲  Oh no! There was a problem fetching the file from GitHub. The request responded with a 404 status. Please try again later."`,
    );
    expect(status).toBe(1);
  });

  it("succeeds for private GitHub username/repo combo with a valid token", async () => {
    let projectDir = getProjectDir("github-username-repo-with-token");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        "private-org/private-repo",
        "--no-git-init",
        "--no-install",
        "--token",
        "valid-token",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
  });

  it.each([
    "https://github.com/react-router-fake-tester-username/react-router-fake-tester-repo",
    "https://github.com/react-router-fake-tester-username/react-router-fake-tester-repo/",
  ])("works for GitHub repo URL %s", async (template) => {
    let projectDir = getProjectDir(
      template.endsWith("/") ? "github-url-trailing-slash" : "github-url",
    );

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        template,
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
  });

  it("works for remote tarballs", async () => {
    let projectDir = getProjectDir("remote-tarball");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        "https://example.com/template.tar.gz",
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
  });

  it("fails for private github release tarballs", async () => {
    let projectDir = getProjectDir("private-release-tarball-no-token");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        "https://github.com/private-org/private-repo/releases/download/v0.0.1/template.tar.gz",
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toMatchInlineSnapshot(
      `"▲  Oh no! There was a problem fetching the file from GitHub. The request responded with a 404 status. Please try again later."`,
    );
    expect(status).toBe(1);
  });

  it("succeeds for private github release tarballs when including token", async () => {
    let projectDir = getProjectDir("private-release-tarball-with-token");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        "https://github.com/private-org/private-repo/releases/download/v0.0.1/template.tar.gz",
        "--token",
        "valid-token",
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
  });

  it("works for different branches and nested paths", async () => {
    let projectDir = getProjectDir("diff-branch");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        "https://github.com/fake-react-router-tester/nested-dir/tree/dev/stack",
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
  });

  it("fails for different branches and nested paths when path doesn't exist", async () => {
    let projectDir = getProjectDir("diff-branch-invalid-path");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        "https://github.com/fake-react-router-tester/nested-dir/tree/dev/this/path/does/not/exist",
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toMatchInlineSnapshot(
      `"▲  Oh no! The path "this/path/does/not/exist" was not found in this GitHub repo."`,
    );
    expect(status).toBe(1);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeFalsy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeFalsy();
  });

  it("works for a path to a tarball on disk", async () => {
    let projectDir = getProjectDir("local-tarball");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        path.join(__dirname, "fixtures", "template.tar.gz"),
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
  });

  it("works for a path to a tgz tarball on disk", async () => {
    let projectDir = getProjectDir("local-tarball");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        path.join(__dirname, "fixtures", "template.tgz"),
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
  });

  it("works for a file URL to a tarball on disk", async () => {
    let projectDir = getProjectDir("file-url-tarball");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        pathToFileURL(
          path.join(__dirname, "fixtures", "template.tar.gz"),
        ).toString(),
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
  });

  it("works for a file path to a directory on disk", async () => {
    let projectDir = getProjectDir("local-directory");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        path.join(__dirname, "fixtures", "blank"),
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
  });

  it("works for a file URL to a directory on disk", async () => {
    let projectDir = getProjectDir("file-url-directory");

    let { status, stderr } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        pathToFileURL(path.join(__dirname, "fixtures", "blank")).toString(),
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
  });

  it("runs npm install by default", async () => {
    let originalUserAgent = process.env.npm_config_user_agent;
    process.env.npm_config_user_agent = undefined;

    let projectDir = getProjectDir("npm-install-default");

    mockSpawnSuccess();

    // Suppress terminal output
    let stdoutMock = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    await createReactRouter([
      projectDir,
      "--template",
      path.join(__dirname, "fixtures", "blank"),
      "--no-git-init",
      "--yes",
      "--no-agent-skills",
    ]);

    stdoutMock.mockReset();

    expect(mockedSpawn).toHaveBeenCalledWith(
      "npm",
      expect.arrayContaining(["install"]),
      expect.anything(),
    );

    process.env.npm_config_user_agent = originalUserAgent;
  });

  it("runs npm install if package manager in user agent string is unknown", async () => {
    let originalUserAgent = process.env.npm_config_user_agent;
    process.env.npm_config_user_agent =
      "unknown_package_manager/1.0.0 npm/? node/v14.17.0 linux x64";

    let projectDir = getProjectDir("npm-install-on-unknown-package-manager");

    mockSpawnSuccess();

    // Suppress terminal output
    let stdoutMock = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    await createReactRouter([
      projectDir,
      "--template",
      path.join(__dirname, "fixtures", "blank"),
      "--no-git-init",
      "--yes",
      "--no-agent-skills",
    ]);

    stdoutMock.mockReset();

    expect(mockedSpawn).toHaveBeenCalledWith(
      "npm",
      expect.arrayContaining(["install"]),
      expect.anything(),
    );

    process.env.npm_config_user_agent = originalUserAgent;
  });

  it("recognizes when npm was used to run the command", async () => {
    let originalUserAgent = process.env.npm_config_user_agent;
    process.env.npm_config_user_agent =
      "npm/8.19.4 npm/? node/v14.17.0 linux x64";

    let projectDir = getProjectDir("npm-install-from-user-agent");

    mockSpawnSuccess();

    // Suppress terminal output
    let stdoutMock = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    await createReactRouter([
      projectDir,
      "--template",
      path.join(__dirname, "fixtures", "blank"),
      "--no-git-init",
      "--yes",
      "--no-agent-skills",
    ]);

    stdoutMock.mockReset();

    expect(mockedSpawn).toHaveBeenCalledWith(
      "npm",
      expect.arrayContaining(["install"]),
      expect.anything(),
    );
    process.env.npm_config_user_agent = originalUserAgent;
  });

  it("recognizes when Yarn was used to run the command", async () => {
    let originalUserAgent = process.env.npm_config_user_agent;
    process.env.npm_config_user_agent =
      "yarn/1.22.18 npm/? node/v14.17.0 linux x64";

    let projectDir = getProjectDir("yarn-create-from-user-agent");

    mockSpawnSuccess();

    // Suppress terminal output
    let stdoutMock = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    await createReactRouter([
      projectDir,
      "--template",
      path.join(__dirname, "fixtures", "blank"),
      "--no-git-init",
      "--yes",
      "--no-agent-skills",
    ]);

    stdoutMock.mockReset();

    expect(mockedSpawn).toHaveBeenCalledWith(
      "yarn",
      expect.arrayContaining(["install"]),
      expect.anything(),
    );
    process.env.npm_config_user_agent = originalUserAgent;
  });

  it("recognizes when pnpm was used to run the command", async () => {
    let originalUserAgent = process.env.npm_config_user_agent;
    process.env.npm_config_user_agent =
      "pnpm/6.32.3 npm/? node/v14.17.0 linux x64";

    let projectDir = getProjectDir("pnpm-create-from-user-agent");

    mockSpawnSuccess();

    // Suppress terminal output
    let stdoutMock = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    await createReactRouter([
      projectDir,
      "--template",
      path.join(__dirname, "fixtures", "blank"),
      "--no-git-init",
      "--yes",
      "--no-agent-skills",
    ]);

    stdoutMock.mockReset();

    expect(mockedSpawn).toHaveBeenCalledWith(
      "pnpm",
      expect.arrayContaining(["install"]),
      expect.anything(),
    );
    process.env.npm_config_user_agent = originalUserAgent;
  });

  it("recognizes when Bun was used to run the command", async () => {
    let originalUserAgent = process.env.npm_config_user_agent;
    process.env.npm_config_user_agent =
      "bun/0.7.0 npm/? node/v14.17.0 linux x64";

    let projectDir = getProjectDir("bun-create-from-user-agent");

    mockSpawnSuccess();

    // Suppress terminal output
    let stdoutMock = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    await createReactRouter([
      projectDir,
      "--template",
      path.join(__dirname, "fixtures", "blank"),
      "--no-git-init",
      "--yes",
      "--no-agent-skills",
    ]);

    stdoutMock.mockReset();

    expect(mockedSpawn).toHaveBeenCalledWith(
      "bun",
      expect.arrayContaining(["install"]),
      expect.anything(),
    );
    process.env.npm_config_user_agent = originalUserAgent;
  });

  it("recognizes when Deno was used to run the command", async () => {
    let originalUserAgent = process.env.npm_config_user_agent;
    process.env.npm_config_user_agent =
      "deno/2.0.6 npm/? deno/2.0.6 linux x86_64";

    let projectDir = getProjectDir("deno-create-from-user-agent");

    mockSpawnSuccess();

    // Suppress terminal output
    let stdoutMock = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    await createReactRouter([
      projectDir,
      "--template",
      path.join(__dirname, "fixtures", "blank"),
      "--no-git-init",
      "--yes",
      "--no-agent-skills",
    ]);

    stdoutMock.mockReset();

    expect(mockedSpawn).toHaveBeenCalledWith(
      "deno",
      expect.arrayContaining(["install"]),
      expect.anything(),
    );
    process.env.npm_config_user_agent = originalUserAgent;
  });

  it("recognizes when nub was used to run the command", async () => {
    let originalUserAgent = process.env.npm_config_user_agent;
    process.env.npm_config_user_agent =
      "nub/0.1.0 npm/? node/v24.0.0 linux x64";

    let projectDir = getProjectDir("nub-create-from-user-agent");

    mockSpawnSuccess();

    // Suppress terminal output
    let stdoutMock = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    await createReactRouter([
      projectDir,
      "--template",
      path.join(__dirname, "fixtures", "blank"),
      "--no-git-init",
      "--yes",
      "--no-agent-skills",
    ]);

    stdoutMock.mockReset();

    expect(mockedSpawn).toHaveBeenCalledWith(
      "nub",
      expect.arrayContaining(["install"]),
      expect.anything(),
    );
    process.env.npm_config_user_agent = originalUserAgent;
  });

  it("supports specifying the package manager, regardless of user agent", async () => {
    let originalUserAgent = process.env.npm_config_user_agent;
    process.env.npm_config_user_agent =
      "yarn/1.22.18 npm/? node/v14.17.0 linux x64";

    let projectDir = getProjectDir("pnpm-create-override");

    mockSpawnSuccess();

    // Suppress terminal output
    let stdoutMock = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    await createReactRouter([
      projectDir,
      "--template",
      path.join(__dirname, "fixtures", "blank"),
      "--no-git-init",
      "--yes",
      "--no-agent-skills",
      "--package-manager",
      "pnpm",
    ]);

    stdoutMock.mockReset();

    expect(mockedSpawn).toHaveBeenCalledWith(
      "pnpm",
      expect.arrayContaining(["install"]),
      expect.anything(),
    );
    process.env.npm_config_user_agent = originalUserAgent;
  });

  it("works when creating an app in the current dir", async () => {
    let emptyDir = getProjectDir("current-dir-if-empty");
    mkdirSync(emptyDir);

    let { status, stderr } = await execCreateReactRouter({
      cwd: emptyDir,
      args: [
        ".",
        "--template",
        path.join(__dirname, "fixtures", "basic"),
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(stderr.trim()).toBeFalsy();
    expect(status).toBe(0);
    expect(existsSync(path.join(emptyDir, "package.json"))).toBeTruthy();
    expect(existsSync(path.join(emptyDir, "app/root.tsx"))).toBeTruthy();
  });

  it("does not copy .git nor node_modules directories if they exist in the template", async () => {
    // Can't really commit this file into a git repo, so just create it as
    // part of the test and then remove it when we're done
    let templateWithIgnoredDirs = path.join(
      __dirname,
      "fixtures",
      "with-ignored-dir",
    );
    mkdirSync(path.join(templateWithIgnoredDirs, ".git"));
    writeFileSync(
      path.join(templateWithIgnoredDirs, ".git", "some-git-file.txt"),
      "",
    );
    mkdirSync(path.join(templateWithIgnoredDirs, "node_modules"));
    writeFileSync(
      path.join(
        templateWithIgnoredDirs,
        "node_modules",
        "some-node-module-file.txt",
      ),
      "",
    );

    let projectDir = getProjectDir("with-git-dir");

    try {
      let { status, stderr } = await execCreateReactRouter({
        args: [
          projectDir,
          "--template",
          templateWithIgnoredDirs,
          "--no-git-init",
          "--no-install",
        ],
      });

      expect(stderr.trim()).toBeFalsy();
      expect(status).toBe(0);
      expect(existsSync(path.join(projectDir, ".git"))).toBeFalsy();
      expect(existsSync(path.join(projectDir, "node_modules"))).toBeFalsy();
      expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
    } finally {
      rmSync(path.join(templateWithIgnoredDirs, ".git"), {
        force: true,
        recursive: true,
      });
      rmSync(path.join(templateWithIgnoredDirs, "node_modules"), {
        force: true,
        recursive: true,
      });
    }
  });

  it("changes star dependencies for only React Router packages", async () => {
    let projectDir = getProjectDir("local-directory");

    let { status } = await execCreateReactRouter({
      args: [
        projectDir,
        "--template",
        path.join(__dirname, "fixtures", "basic"),
        "--no-git-init",
        "--no-install",
      ],
    });

    expect(status).toBe(0);

    let packageJsonPath = path.join(projectDir, "package.json");
    let packageJson = JSON.parse(String(readFileSync(packageJsonPath, "utf8")));
    let dependencies = packageJson.dependencies;

    expect(dependencies).toMatchObject({
      "react-router": expect.any(String),
      "@react-router/node": expect.any(String),
      "not-react-router": "*",
    });
  });

  describe("when project directory contains files", () => {
    describe("interactive shell", () => {
      let interactive = true;

      it("works without prompt when there are no collisions", async () => {
        let projectDir = getProjectDir("not-empty-dir-interactive");
        mkdirSync(projectDir);
        writeFileSync(path.join(projectDir, "some-file.txt"), "");

        let { status, stderr } = await execCreateReactRouter({
          args: [
            projectDir,
            "--template",
            path.join(__dirname, "fixtures", "basic"),
            "--no-git-init",
            "--no-install",
          ],
          interactive,
        });

        expect(stderr.trim()).toBeFalsy();
        expect(status).toBe(0);
        expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
        expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
      });

      it("prompts for overwrite when there are collisions", async () => {
        let notEmptyDir = getProjectDir("not-empty-dir-interactive-collisions");
        mkdirSync(notEmptyDir);
        writeFileSync(path.join(notEmptyDir, "package.json"), "");
        writeFileSync(path.join(notEmptyDir, "tsconfig.json"), "");

        let { status, stdout, stderr } = await execCreateReactRouter({
          args: [
            notEmptyDir,
            "--template",
            path.join(__dirname, "fixtures", "basic"),
            "--no-git-init",
            "--no-install",
          ],
          interactive,
          interactions: [
            {
              question: /contains files that will be overwritten/i,
              type: ["y"],
            },
          ],
        });

        expect(stdout).toContain("Files that would be overwritten:");
        expect(stdout).toContain("package.json");
        expect(stdout).toContain("tsconfig.json");
        expect(status).toBe(0);
        expect(stderr.trim()).toBeFalsy();
        expect(existsSync(path.join(notEmptyDir, "package.json"))).toBeTruthy();
        expect(
          existsSync(path.join(notEmptyDir, "tsconfig.json")),
        ).toBeTruthy();
        expect(existsSync(path.join(notEmptyDir, "app/root.tsx"))).toBeTruthy();
      });

      it("works without prompt when --overwrite is specified", async () => {
        let projectDir = getProjectDir(
          "not-empty-dir-interactive-collisions-overwrite",
        );
        mkdirSync(projectDir);
        writeFileSync(path.join(projectDir, "package.json"), "");
        writeFileSync(path.join(projectDir, "tsconfig.json"), "");

        let { status, stdout, stderr } = await execCreateReactRouter({
          args: [
            projectDir,
            "--template",
            path.join(__dirname, "fixtures", "basic"),
            "--overwrite",
            "--no-git-init",
            "--no-install",
          ],
        });

        expect(stdout).toContain(
          "Overwrite: overwriting files due to `--overwrite`",
        );
        expect(stdout).toContain("package.json");
        expect(stdout).toContain("tsconfig.json");
        expect(status).toBe(0);
        expect(stderr.trim()).toBeFalsy();
        expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
        expect(existsSync(path.join(projectDir, "tsconfig.json"))).toBeTruthy();
        expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
      });
    });

    describe("non-interactive shell", () => {
      let interactive = false;

      it("works when there are no collisions", async () => {
        let projectDir = getProjectDir("not-empty-dir-non-interactive");
        mkdirSync(projectDir);
        writeFileSync(path.join(projectDir, "some-file.txt"), "");

        let { status, stderr } = await execCreateReactRouter({
          args: [
            projectDir,
            "--template",
            path.join(__dirname, "fixtures", "basic"),
            "--no-git-init",
            "--no-install",
          ],
          interactive,
        });

        expect(stderr.trim()).toBeFalsy();
        expect(status).toBe(0);
        expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
        expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
      });

      it("errors when there are collisions", async () => {
        let projectDir = getProjectDir(
          "not-empty-dir-non-interactive-collisions",
        );
        mkdirSync(projectDir);
        writeFileSync(path.join(projectDir, "package.json"), "");
        writeFileSync(path.join(projectDir, "tsconfig.json"), "");

        let { status, stderr } = await execCreateReactRouter({
          args: [
            projectDir,
            "--template",
            path.join(__dirname, "fixtures", "basic"),
            "--no-git-init",
            "--no-install",
          ],
          interactive,
        });

        expect(stderr.trim()).toMatchInlineSnapshot(`
         "▲  Oh no! Destination directory contains files that would be overwritten
                  and no \`--overwrite\` flag was included in a non-interactive
                  environment. The following files would be overwritten:
                    package.json
                    tsconfig.json"
        `);
        expect(status).toBe(1);
        expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeFalsy();
      });

      it("works when there are collisions and --overwrite is specified", async () => {
        let projectDir = getProjectDir(
          "not-empty-dir-non-interactive-collisions-overwrite",
        );
        mkdirSync(projectDir);
        writeFileSync(path.join(projectDir, "package.json"), "");
        writeFileSync(path.join(projectDir, "tsconfig.json"), "");

        let { status, stdout, stderr } = await execCreateReactRouter({
          args: [
            projectDir,
            "--template",
            path.join(__dirname, "fixtures", "basic"),
            "--no-git-init",
            "--no-install",
            "--overwrite",
          ],
          interactive,
        });

        expect(stdout).toContain(
          "Overwrite: overwriting files due to `--overwrite`",
        );
        expect(stdout).toContain("package.json");
        expect(stdout).toContain("tsconfig.json");
        expect(status).toBe(0);
        expect(stderr.trim()).toBeFalsy();
        expect(existsSync(path.join(projectDir, "package.json"))).toBeTruthy();
        expect(existsSync(path.join(projectDir, "tsconfig.json"))).toBeTruthy();
        expect(existsSync(path.join(projectDir, "app/root.tsx"))).toBeTruthy();
      });
    });
  });

  describe("errors", () => {
    it("identifies when a github repo is not accessible (403)", async () => {
      let projectDir = getProjectDir("repo-403");

      let { status, stderr } = await execCreateReactRouter({
        args: [
          projectDir,
          "--template",
          "error-username/403",
          "--no-git-init",
          "--no-install",
        ],
      });

      expect(stderr.trim()).toMatchInlineSnapshot(
        `"▲  Oh no! There was a problem fetching the file from GitHub. The request responded with a 403 status. Please try again later."`,
      );
      expect(status).toBe(1);
    });

    it("identifies when a github repo does not exist (404)", async () => {
      let projectDir = getProjectDir("repo-404");

      let { status, stderr } = await execCreateReactRouter({
        args: [
          projectDir,
          "--template",
          "error-username/404",
          "--no-git-init",
          "--no-install",
        ],
      });

      expect(stderr.trim()).toMatchInlineSnapshot(
        `"▲  Oh no! There was a problem fetching the file from GitHub. The request responded with a 404 status. Please try again later."`,
      );
      expect(status).toBe(1);
    });

    it("identifies when something unknown goes wrong with the repo request (4xx)", async () => {
      let projectDir = getProjectDir("repo-4xx");

      let { status, stderr } = await execCreateReactRouter({
        args: [
          projectDir,
          "--template",
          "error-username/400",
          "--no-git-init",
          "--no-install",
        ],
      });

      expect(stderr.trim()).toMatchInlineSnapshot(
        `"▲  Oh no! There was a problem fetching the file from GitHub. The request responded with a 400 status. Please try again later."`,
      );
      expect(status).toBe(1);
    });

    it("identifies when a remote tarball does not exist (404)", async () => {
      let projectDir = getProjectDir("remote-tarball-404");

      let { status, stderr } = await execCreateReactRouter({
        args: [
          projectDir,
          "--template",
          "https://example.com/error/404/template.tar.gz",
          "--no-git-init",
          "--no-install",
        ],
      });

      expect(stderr.trim()).toMatchInlineSnapshot(
        `"▲  Oh no! There was a problem fetching the file. The request responded with a 404 status. Please try again later."`,
      );
      expect(status).toBe(1);
    });

    it("identifies when a remote tarball does not exist (4xx)", async () => {
      let projectDir = getProjectDir("remote-tarball-4xx");

      let { status, stderr } = await execCreateReactRouter({
        args: [
          projectDir,
          "--template",
          "https://example.com/error/400/template.tar.gz",
          "--no-git-init",
          "--no-install",
        ],
      });

      expect(stderr.trim()).toMatchInlineSnapshot(
        `"▲  Oh no! There was a problem fetching the file. The request responded with a 400 status. Please try again later."`,
      );
      expect(status).toBe(1);
    });
  });
});

async function execCreateReactRouter({
  args = [],
  interactions = [],
  interactive = true,
  env = {},
  mockNetwork = true,
  cwd,
}: {
  args: string[];
  interactive?: boolean;
  interactions?: ShellInteractions;
  env?: Record<string, string>;
  mockNetwork?: boolean;
  cwd?: string;
}) {
  let cliPath = await ensureBuiltCli();
  let controlsAgentSkills = args.some((arg) =>
    ["--agent-skills", "--no-agent-skills", "--yes"].includes(arg),
  );
  let answersAgentSkillsPrompt = interactions.some(({ question }) =>
    question.test("agent skill"),
  );

  if (interactive && !controlsAgentSkills && !answersAgentSkillsPrompt) {
    args = [...args, "--no-agent-skills"];
  }

  let proc = spawn(
    "node",
    [
      ...(mockNetwork
        ? [
            "--no-warnings=ExperimentalWarning",
            "--import",
            pathToFileURL(path.join(__dirname, "./msw-register.ts")).href,
          ]
        : []),
      cliPath,
      ...args,
    ],
    {
      cwd,
      stdio: [null, null, null],
      env: {
        ...process.env,
        ...env,
        CREATE_REACT_ROUTER_TEST_DIR: __dirname,
        NODE_OPTIONS: [process.env.NODE_OPTIONS, "--no-deprecation"]
          .filter(Boolean)
          .join(" "),
        ...(interactive
          ? { CREATE_REACT_ROUTER_FORCE_INTERACTIVE: "true" }
          : {}),
      },
    },
  );

  return await interactWithShell(proc, interactions);
}

async function ensureBuiltCli() {
  if (!builtCliPromise) {
    builtCliPromise = Promise.resolve().then(() => {
      let pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
      execFileSync(pnpm, ["run", "--filter", "create-react-router", "build"], {
        cwd: REPO_ROOT,
        env: { ...process.env, NO_COLOR: "1" },
        stdio: "pipe",
      });
      execFileSync(
        pnpm,
        ["run", "--filter", "create-react-router", "prepack"],
        {
          cwd: REPO_ROOT,
          env: { ...process.env, NO_COLOR: "1" },
          stdio: "pipe",
        },
      );
      return BUILT_CLI;
    });
  }

  return builtCliPromise;
}

interface ShellResult {
  status: number | "timeout" | null;
  stdout: string;
  stderr: string;
}

type ShellInteractions = Array<
  | { question: RegExp; type: Array<String>; answer?: never }
  | { question: RegExp; answer: RegExp; type?: never }
>;

async function interactWithShell(
  proc: ChildProcessWithoutNullStreams,
  interactions: ShellInteractions,
): Promise<ShellResult> {
  proc.stdin.setDefaultEncoding("utf-8");

  let deferred = defer<ShellResult>();

  let stepNumber = 0;

  let stdout = "";
  let stderr = "";
  proc.stdout.on("data", (chunk: unknown) => {
    if (chunk instanceof Buffer) {
      chunk = String(chunk);
    }
    if (typeof chunk !== "string") {
      console.error({ stdoutChunk: chunk });
      throw new Error("stdout chunk is not a string");
    }
    stdout += stripAnsi(maskTempDir(chunk));
    let step = interactions[stepNumber];
    if (!step) return;
    let { question, answer, type } = step;
    if (question.test(chunk)) {
      if (answer) {
        let currentSelection = chunk
          .split("\n")
          .slice(1)
          .find(
            (line) =>
              line.includes("❯") || line.includes(">") || line.includes("●"),
          );

        if (currentSelection && answer.test(currentSelection)) {
          proc.stdin.write(ENTER);
          stepNumber += 1;
        } else {
          proc.stdin.write(DOWN);
        }
      } else if (type) {
        for (let command of type) {
          proc.stdin.write(command);
        }
        stepNumber += 1;
      }
    }

    if (stepNumber === interactions.length) {
      proc.stdin.end();
    }
  });

  proc.stderr.on("data", (chunk: unknown) => {
    if (chunk instanceof Buffer) {
      chunk = String(chunk);
    }
    if (typeof chunk !== "string") {
      console.error({ stderrChunk: chunk });
      throw new Error("stderr chunk is not a string");
    }
    stderr += stripAnsi(maskTempDir(chunk));
  });

  proc.on("close", (status) => {
    deferred.resolve({ status, stdout, stderr });
  });

  // this ensures that if we do timeout we at least get as much useful
  // output as possible.
  let timeout = setTimeout(() => {
    if (deferred.state.current === "pending") {
      proc.kill();
      deferred.resolve({ status: "timeout", stdout, stderr });
    }
  }, jestTimeout);

  let result = await deferred.promise;
  clearTimeout(timeout);

  return result;
}

function defer<Value>() {
  let resolve: (value: Value) => void, reject: (reason?: any) => void;
  let state: { current: "pending" | "resolved" | "rejected" } = {
    current: "pending",
  };
  let promise = new Promise<Value>((res, rej) => {
    resolve = (value: Value) => {
      state.current = "resolved";
      return res(value);
    };
    reject = (reason?: any) => {
      state.current = "rejected";
      return rej(reason);
    };
  });
  return { promise, resolve: resolve!, reject: reject!, state };
}
