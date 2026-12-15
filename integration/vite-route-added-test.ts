import fs from "node:fs/promises";
import path from "node:path";
import { test, expect } from "@playwright/test";
import getPort from "get-port";

import { createProject, dev, viteConfig } from "./helpers/vite.js";

const files = {
  "app/routes/_index.tsx": String.raw`
    import { useState, useEffect } from "react";
    import { Link } from "react-router";

    export default function IndexRoute() {
      const [mounted, setMounted] = useState(false);
      useEffect(() => {
        setMounted(true);
      }, []);

      return (
        <p data-mounted>Mounted: {mounted ? "yes" : "no"}</p>
      );
    }
  `,
};

test.describe(async () => {
  let port: number;
  let cwd: string;
  let stop: () => void;

  test.beforeAll(async () => {
    port = await getPort();
    cwd = await createProject({
      "vite.config.js": await viteConfig.basic({ port }),
      ...files,
    });
    stop = await dev({ cwd, port });
  });
  test.afterAll(() => stop());

  test("Vite / dev / route added", async ({ page, browserName }) => {
    test.skip(
      browserName === "webkit",
      "Safari caches too aggressively, browser manifest is cached with old routes",
    );

    let pageErrors: Error[] = [];
    page.on("pageerror", (error) => pageErrors.push(error));

    // wait for hydration to make sure initial virtual modules are loaded
    await page.goto(`http://localhost:${port}/`, { waitUntil: "networkidle" });
    await expect(page.locator("[data-mounted]")).toHaveText("Mounted: yes");

    // add new route file
    await fs.writeFile(
      path.join(cwd, "app/routes/new.tsx"),
      String.raw`
        export function loader() {
          return "new route";
        }

        // Receiving loaderData as a prop requires the Vite plugin to recognize
        // this file as a route after the manifest changes.
        export default function Route({ loaderData }) {
          return <div id="new">{loaderData}</div>;
        }
      `,
      "utf-8",
    );

    // client is not notified of new route addition (https://github.com/remix-run/remix/issues/7894)
    // however server can handle new route
    await expect
      .poll(async () => {
        await page.goto(`http://localhost:${port}/new`);
        return page.getByText("new route").isVisible();
      })
      .toBe(true);
  });
});
