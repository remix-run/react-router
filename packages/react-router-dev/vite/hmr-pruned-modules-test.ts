import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as vite from "vite";

import { reactRouterVitePlugin as reactRouter } from "./plugin";

describe("HMR for pruned modules", () => {
  jest.setTimeout(30_000);

  it("ignores pruned CSS and CSS module edits and reloads changes on re-import", async () => {
    let tmp = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "rr-hmr-pruned-")),
    );
    let repoRoot = path.resolve(import.meta.dirname, "../../..");

    await fs.mkdir(path.join(tmp, "app/routes"), { recursive: true });
    await fs.mkdir(path.join(tmp, "node_modules/@react-router"), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(tmp, "package.json"),
      JSON.stringify({
        type: "module",
        dependencies: {
          isbot: "*",
          react: "*",
          "react-dom": "*",
          "react-router": "*",
        },
      }),
    );
    await fs.symlink(
      path.join(repoRoot, "packages/react-router"),
      path.join(tmp, "node_modules/react-router"),
    );
    await fs.symlink(
      path.join(repoRoot, "packages/react-router-dev"),
      path.join(tmp, "node_modules/@react-router/dev"),
    );
    for (let dep of ["react", "react-dom", "vite", "isbot"]) {
      await fs.symlink(
        path.join(repoRoot, "node_modules", dep),
        path.join(tmp, "node_modules", dep),
      );
    }

    await fs.writeFile(
      path.join(tmp, "vite.config.ts"),
      "export default {};\n",
    );
    await fs.writeFile(
      path.join(tmp, "app/root.tsx"),
      "export default function App() { return null; }\n",
    );
    await fs.writeFile(
      path.join(tmp, "app/routes.ts"),
      `export default [{ index: true, file: "routes/home.tsx" }];\n`,
    );
    await fs.writeFile(
      path.join(tmp, "app/routes/active.css"),
      ".active { color: black; }\n",
    );
    await fs.writeFile(
      path.join(tmp, "app/routes/home.css"),
      ".a { color: red; }\n",
    );
    await fs.writeFile(
      path.join(tmp, "app/routes/home.module.css"),
      ".b { color: blue; }\n",
    );
    await fs.writeFile(
      path.join(tmp, "app/routes/home.tsx"),
      `import "./active.css";\nimport "./home.css";\nimport s from "./home.module.css";\nexport default function Home() { return s.b; }\n`,
    );

    let server = await vite.createServer({
      root: tmp,
      configFile: path.join(tmp, "vite.config.ts"),
      logLevel: "silent",
      plugins: [reactRouter()],
      server: { port: 0, hmr: { port: 0 }, watch: { ignored: ["**/*"] } },
    });

    let sends: unknown[] = [];
    let origSend = server.environments.client.hot.send.bind(
      server.environments.client.hot,
    );
    server.environments.client.hot.send = ((payload: unknown) => {
      sends.push(payload);
      return origSend(payload as any);
    }) as typeof origSend;

    let triggerChange = async (relPath: string) => {
      let fullPath = path.join(tmp, relPath);
      for (let fn of server.watcher.listeners("change")) {
        await fn(fullPath);
      }
    };

    try {
      await server.transformRequest("/app/routes/home.tsx");
      await server.environments.ssr.transformRequest("/app/routes/home.tsx");
      await server.transformRequest("/app/routes/active.css");
      await server.transformRequest("/app/routes/home.css");
      await server.transformRequest("/app/routes/home.module.css");

      await fs.writeFile(
        path.join(tmp, "app/routes/home.tsx"),
        `import "./active.css";\nexport default function Home() { return null; }\n`,
      );
      await triggerChange("app/routes/home.tsx");
      await server.transformRequest("/app/routes/home.tsx");

      sends.length = 0;
      await fs.writeFile(
        path.join(tmp, "app/routes/home.css"),
        ".a { color: green; }\n",
      );
      await triggerChange("app/routes/home.css");
      expect(sends).toEqual([]);

      sends.length = 0;
      await fs.writeFile(
        path.join(tmp, "app/routes/home.module.css"),
        ".b { color: yellow; }\n",
      );
      await triggerChange("app/routes/home.module.css");
      expect(sends).toEqual([]);

      sends.length = 0;
      await fs.writeFile(
        path.join(tmp, "app/routes/active.css"),
        ".active { color: white; }\n",
      );
      await triggerChange("app/routes/active.css");
      expect(
        sends.some(
          (payload: any) =>
            payload && typeof payload === "object" && payload.type === "update",
        ),
      ).toBe(true);

      await fs.writeFile(
        path.join(tmp, "app/routes/home.tsx"),
        `import "./active.css";\nimport "./home.css";\nexport default function Home() { return null; }\n`,
      );
      await triggerChange("app/routes/home.tsx");
      await server.transformRequest("/app/routes/home.tsx");
      let reimported = await server.transformRequest("/app/routes/home.css");
      expect(reimported?.code).toContain("green");
    } finally {
      await server.close();
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
