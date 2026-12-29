import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

import { test, expect } from "@playwright/test";
import getPort from "get-port";
import waitOn from "wait-on";

import { PlaywrightFixture } from "./helpers/playwright-fixture.js";
import type { Fixture, AppFixture } from "./helpers/create-fixture.js";
import {
  createAppFixture,
  createFixture,
  js,
} from "./helpers/create-fixture.js";
import {
  build,
  createProject,
  reactRouterConfig,
  type TemplateName,
} from "./helpers/vite.js";

const templateNames = [
  "vite-7-template",
  "rsc-vite-framework",
] as const satisfies TemplateName[];

test.describe("react-router-serve", () => {
  for (const templateName of templateNames) {
    test.describe(`template: ${templateName}`, () => {
      let fixture: Fixture;
      let appFixture: AppFixture;

      test.beforeEach(async ({ context }) => {
        await context.route(/\.(data|rsc)$/, async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 50));
          route.continue();
        });
      });

      test.beforeAll(async () => {
        fixture = await createFixture({
          templateName,
          useReactRouterServe: true,
          files: {
            "app/routes/_index.tsx": js`
              import { useLoaderData, Link } from "react-router";

              export function loader() {
                return "pizza";
              }

              export default function Index() {
                let data = useLoaderData();
                return (
                  <div>
                    {data}
                    <Link to="/burgers">Other Route</Link>
                  </div>
                )
              }
            `,

            "app/routes/burgers.tsx": js`
              export default function Index() {
                return <div>cheeseburger</div>;
              }
            `,
          },
        });

        // This creates an interactive app using playwright.
        appFixture = await createAppFixture(fixture);
      });

      test.afterAll(() => {
        appFixture.close();
      });

      test("should start and perform client side navigation", async ({
        page,
      }) => {
        let app = new PlaywrightFixture(appFixture, page);
        // You can test any request your app might get using `fixture`.
        let response = await fixture.requestDocument("/");
        expect(await response.text()).toMatch("pizza");

        // If you need to test interactivity use the `app`
        await app.goto("/");
        await app.clickLink("/burgers");
        await page.waitForSelector("text=cheeseburger");
      });
    });
  }

  test.describe("API-only mode", () => {
    let fixture: Fixture;
    let appFixture: AppFixture;

    test.beforeAll(async () => {
      fixture = await createFixture({
        useReactRouterServe: true,
        files: {
          "react-router.config.ts": reactRouterConfig({
            ssr: "unstable_api-only",
          }),
          "app/routes/api.tsx": js`
            export function loader() {
              return { message: "api-only-loader" };
            }
          `,
        },
      });
      appFixture = await createAppFixture(fixture);
    });

    test.afterAll(() => {
      appFixture.close();
    });

    test("serves the SPA fallback and forwards data requests", async () => {
      let documentResponse = await fetch(`${appFixture.serverUrl}/`);
      expect(documentResponse.status).toBe(200);
      let document = await documentResponse.text();
      expect(document).toContain("window.__reactRouterContext");

      let fallbackResponse = await fetch(
        `${appFixture.serverUrl}/does-not-exist`,
      );
      expect(fallbackResponse.status).toBe(200);
      expect(await fallbackResponse.text()).toBe(document);

      let dataResponse = await fetch(`${appFixture.serverUrl}/api.data`);
      expect(dataResponse.status).toBe(200);
      expect(await dataResponse.text()).toContain("api-only-loader");
    });
  });

  test.describe("well-known URIs", () => {
    for (const templateName of templateNames) {
      test.describe(`template: ${templateName}`, () => {
        let fixture: Fixture;
        let appFixture: AppFixture;

        test.beforeAll(async () => {
          fixture = await createFixture({
            templateName,
            useReactRouterServe: true,
            files: {
              "public/.well-known/security.txt":
                "Contact: mailto:security@example.com",
              "public/.hidden.txt": "should not be served",
              // Handle requests that fall through static serving without logging
              // an expected unmatched-route error from the default boundary.
              "app/routes/$.tsx": js`
                export function loader() {
                  return new Response("Not Found", { status: 404 });
                }
              `,
            },
          });
          appFixture = await createAppFixture(fixture);
        });

        test.afterAll(() => {
          appFixture.close();
        });

        test("serves files under /.well-known", async () => {
          let response = await fetch(
            `${appFixture.serverUrl}/.well-known/security.txt`,
          );
          expect(response.status).toBe(200);
          expect(await response.text()).toContain(
            "Contact: mailto:security@example.com",
          );
        });

        test("keeps other dotfiles hidden", async () => {
          let response = await fetch(`${appFixture.serverUrl}/.hidden.txt`);
          expect(response.status).toBe(404);
          expect(await response.text()).not.toContain("should not be served");
        });
      });
    }
  });

  test.describe("shutdown", () => {
    test.skip(
      process.platform === "win32",
      "Windows terminates the process instead of delivering the signal",
    );

    for (const templateName of templateNames) {
      test.describe(`template: ${templateName}`, () => {
        let cwd: string;

        test.beforeAll(async () => {
          cwd = await createProject(
            {
              "app/routes/slow.tsx": js`
                import { setTimeout as sleep } from "node:timers/promises";

                export async function loader() {
                  await sleep(300);
                  return new Response("slow");
                }
              `,
              "app/routes/open-handle.tsx": js`
                export function loader() {
                  setInterval(() => {}, 1000);
                  return new Response("open");
                }
              `,
              "app/routes/own-listener.tsx": js`
                export function loader() {
                  let handle = setInterval(() => {}, 1000);
                  process.once("SIGTERM", () => {
                    setTimeout(() => {
                      console.log("cleaned up");
                      clearInterval(handle);
                    }, 500);
                  });
                  return new Response("own");
                }
              `,
            },
            templateName,
          );
          expect(build({ cwd }).status).toBe(0);
        });

        async function start() {
          let port = await getPort();
          let proc = spawn(
            process.execPath,
            [
              "node_modules/@react-router/serve/dist/cli.js",
              "build/server/index.js",
            ],
            {
              cwd,
              env: {
                NODE_ENV: "production",
                HOST: "127.0.0.1",
                PORT: `${port}`,
              },
            },
          );
          let stdout = "";
          proc.stdout.on("data", (chunk) => (stdout += chunk));
          proc.stderr.resume();
          await waitOn({ resources: [`tcp:127.0.0.1:${port}`], interval: 50 });

          let exited = once(proc, "exit");
          return {
            url: `http://127.0.0.1:${port}`,
            stdout: () => stdout,
            async stop(signal: NodeJS.Signals = "SIGTERM") {
              proc.kill(signal);
              let result = await Promise.race([exited, sleep(8_000)]);
              if (!result) proc.kill("SIGKILL");
              return result ? result[0] : "still running";
            },
          };
        }

        function get(url: string, agent: http.Agent) {
          return new Promise<string>((resolve, reject) => {
            http
              .get(url, { agent }, (res) => {
                let body = "";
                res.on("data", (chunk) => (body += chunk));
                res.on("end", () => resolve(body));
              })
              .on("error", reject);
          });
        }

        for (let signal of ["SIGTERM", "SIGINT"] as const) {
          test(`exits on ${signal} when the app has an open handle`, async () => {
            let server = await start();
            let agent = new http.Agent();
            expect(await get(`${server.url}/open-handle`, agent)).toBe("open");
            let request = get(`${server.url}/slow`, agent);
            await sleep(100);

            expect(await server.stop(signal)).toBe(0);
            expect(await request).toBe("slow");
          });
        }

        test("exits when a client keeps reusing its connection", async () => {
          let server = await start();
          let agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
          let bodies: string[] = [];
          let client = (async () => {
            while (true) bodies.push(await get(`${server.url}/slow`, agent));
          })().catch((error) => error.code);
          await sleep(500);

          expect(await server.stop()).toBe(0);
          // Only a new connection is refused, no request is cut off
          expect(await client).toBe("ECONNREFUSED");
          expect(bodies.every((body) => body === "slow")).toBe(true);
        });

        test("lets an app with its own listener finish", async () => {
          let server = await start();
          let agent = new http.Agent();
          expect(await get(`${server.url}/own-listener`, agent)).toBe("own");

          expect(await server.stop()).toBe(0);
          expect(server.stdout()).toContain("cleaned up");
        });
      });
    }
  });
});
