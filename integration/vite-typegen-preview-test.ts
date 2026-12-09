import fs from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import dedent from "dedent";

import type { TemplateName } from "./helpers/vite.js";
import {
  build,
  createProject,
  reactRouterConfig,
  test,
  viteConfig,
} from "./helpers/vite.js";

const js = dedent;

const templateNames = [
  "vite-7-template",
  "vite-8-template",
  "rsc-vite-framework",
] as const satisfies TemplateName[];

// Typegen in the Vite plugin clears the types directory before writing it and
// then watches the app directory, so a file placed there beforehand is gone
// once typegen (and with it the watcher) has started.
const SENTINEL_FILE = ".react-router/types/sentinel.txt";

const files = {
  "app/routes/_index.tsx": js`
    export default function Index() {
      return <h1>Index</h1>;
    }
  `,
  "app/routes/about.tsx": js`
    export default function About() {
      return <h1>About</h1>;
    }
  `,
  [SENTINEL_FILE]: "sentinel",
};

const sentinelExists = (cwd: string) =>
  fs.existsSync(path.join(cwd, SENTINEL_FILE));

test.describe("Vite typegen", () => {
  for (const templateName of templateNames) {
    test.describe(templateName, () => {
      test("runs typegen during dev", async ({ dev }) => {
        let { cwd } = await dev(
          async ({ port }) => ({
            ...files,
            "react-router.config.ts": reactRouterConfig(),
            "vite.config.ts": await viteConfig.basic({ port, templateName }),
          }),
          templateName,
        );

        await expect.poll(() => sentinelExists(cwd)).toBe(false);
      });

      test("does not run typegen while prerendering", async () => {
        // RSC Framework already skips typegen for build requests
        test.skip(templateName === "rsc-vite-framework");

        let cwd = await createProject(
          {
            ...files,
            "react-router.config.ts": reactRouterConfig({
              prerender: ["/", "/about"],
            }),
          },
          templateName,
        );

        let result = build({ cwd });
        expect(result.stderr.toString()).toBeFalsy();
        expect(result.status).toBe(0);
        expect(
          fs.existsSync(path.join(cwd, "build/client/about/index.html")),
        ).toBe(true);

        expect(sentinelExists(cwd)).toBe(true);
      });

      test("does not run typegen during vite preview", async ({
        vitePreview,
      }) => {
        let { cwd } = await vitePreview(
          async () => ({
            ...files,
            "react-router.config.ts": reactRouterConfig(),
          }),
          templateName,
        );

        // Typegen starts in the background, so give it time to clear the
        // types directory before checking that it didn't
        await new Promise((resolve) => setTimeout(resolve, 1000));
        expect(sentinelExists(cwd)).toBe(true);
      });
    });
  }
});
