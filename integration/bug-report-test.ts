import { expect } from "@playwright/test";

import { createEditor, test, viteConfig } from "./helpers/vite.js";

const js = String.raw;

////////////////////////////////////////////////////////////////////////////////
// 👋 Hola! I'm here to help you write a great bug report pull request.
//
// You don't need to fix the bug, this is just to report one.
//
// The pull request you are submitting is supposed to fail when created, to let
// the team see the erroneous behavior, and understand what's going wrong.
//
// If you happen to have a fix as well, it will have to be applied in a subsequent
// commit to this pull request, and your now-succeeding test will have to be moved
// to the appropriate file.
//
// First, make sure to install dependencies and build React Router. From the root of
// the project, run this:
//
//    ```
//    pnpm install && pnpm build
//    ```
//
// If you have never installed playwright on your system before, you may also need
// to install a browser engine:
//
//    ```
//    pnpm exec playwright install chromium
//    ```
//
// Now try running this test:
//
//    ```
//    pnpm test:integration bug-report --project chromium
//    ```
//
// You can add `--watch` to the end to have it re-run on file changes:
//
//    ```
//    pnpm test:integration bug-report --project chromium --watch
//    ```
////////////////////////////////////////////////////////////////////////////////

test("dev server picks up edited .env values after restarting", async ({
  page,
  dev,
}) => {
  let { cwd, port } = await dev(async ({ port }) => ({
    "vite.config.js": await viteConfig.basic({ port }),
    ".env": "ENV_VAR_FROM_DOTENV_FILE=old\n",
    "app/routes.ts": js`
      import { type RouteConfig, index } from "@react-router/dev/routes";

      export default [index("routes/_index.tsx")] satisfies RouteConfig;
    `,
    "app/routes/_index.tsx": js`
      import { useLoaderData } from "react-router";

      export const loader = () => process.env.ENV_VAR_FROM_DOTENV_FILE;

      export default function Index() {
        return <div data-env>{useLoaderData()}</div>;
      }
    `,
  }));
  let url = `http://localhost:${port}/`;

  await page.goto(url, { waitUntil: "networkidle" });
  await expect(page.locator("[data-env]")).toHaveText("old");

  // Vite restarts the dev server in the same process when `.env` changes
  let edit = createEditor(cwd);
  await edit(".env", () => "ENV_VAR_FROM_DOTENV_FILE=new\n");

  await expect
    .poll(
      async () => {
        await page.goto(url, { waitUntil: "networkidle" });
        return page.locator("[data-env]").textContent();
      },
      { timeout: 10_000 },
    )
    .toBe("new");
});

////////////////////////////////////////////////////////////////////////////////
// 💿 Finally, push your changes to your fork of React Router
// and open a pull request!
////////////////////////////////////////////////////////////////////////////////
