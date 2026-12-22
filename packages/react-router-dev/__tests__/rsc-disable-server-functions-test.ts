import { disableServerFunctionsPlugin } from "../vite/rsc/disable-server-functions";
import { preloadVite } from "../vite/vite";

beforeAll(() => preloadVite());

describe("disableServerFunctionsPlugin", () => {
  function createPlugin(disabled: boolean, serverRefKeys: string[] = []) {
    return disableServerFunctionsPlugin({
      isDisabled: () => disabled,
      getRootDirectory: () => "/project",
      getRSCEntry: () => "/project/app/entry.rsc.tsx",
      serverFunctionsModule: { id: "flag", resolvedId: "\0flag" },
      getViteConfig: () =>
        ({
          plugins: [
            {
              name: "rsc:minimal",
              api: {
                manager: {
                  isScanBuild: false,
                  serverReferences: {
                    metaMap: new Map(
                      serverRefKeys.map((k) => [k, { importId: k }]),
                    ),
                  },
                },
              },
            },
          ],
        }) as any,
    });
  }

  test("returns empty server-references manifest and rejects dev server reference validation when disabled", () => {
    let plugin = createPlugin(true);
    let resolveId = plugin.resolveId as Function;
    let load = plugin.load as Function;
    let error = jest.fn((msg: string) => {
      throw new Error(msg);
    });

    expect(
      resolveId.call({ error }, "virtual:vite-rsc/server-references"),
    ).toBe("\0virtual:vite-rsc/server-references");
    expect(
      load.call({ error }, "\0virtual:vite-rsc/server-references"),
    ).toEqual({
      code: "export default {};\n",
      map: null,
    });

    expect(() =>
      load.call(
        { error },
        "\0virtual:vite-rsc/reference-validation?type=server&id=foo",
      ),
    ).toThrow(/Server functions are disabled/);

    // Client reference validation is unaffected
    expect(
      load.call(
        { error },
        "\0virtual:vite-rsc/reference-validation?type=client&id=foo",
      ),
    ).toBeUndefined();
  });

  describe("transform", () => {
    function transform(code: string, id = "/project/app/actions.ts") {
      return (createPlugin(true).transform as Function).call(
        {
          error(message: string) {
            throw new Error(message);
          },
        },
        code,
        id,
      );
    }

    test.each([
      ["module", `"use server";\nexport async function act() {}`],
      ["after another directive", `"use strict";\n'use server';\nexport {};`],
      ["function", `async function save() { "use server"; }`],
      ["arrow function", `const save = async () => { "use server"; };`],
      ["object method", `const o = { async save() { "use server"; } };`],
      ["static method", `class A { static async save() { "use server"; } }`],
      [
        "alongside standard decorators",
        `@dec class A {}\nasync function save() { "use server"; }`,
      ],
    ])("errors on a directive: %s", async (_, code) => {
      await expect(transform(code)).rejects.toThrow(
        /"use server" directive is not allowed in app\/actions\.ts/,
      );
    });

    test.each([
      "/project/node_modules/some-pkg/actions.js",
      "/project/app/route.tsx?server-route-module=",
      "\0virtual:generated-actions",
    ])("checks %j", async (id) => {
      await expect(
        transform(`"use server";\nexport async function act() {}`, id),
      ).rejects.toThrow(/"use server" directive is not allowed/);
    });

    test.each([
      `// "use server"\nexport const label = "use server";`,
      `const x = 1;\n"use server";`,
      `function f() { if (true) { "use server"; } }`,
    ])("ignores text that isn't a directive: %j", async (code) => {
      await expect(transform(code)).resolves.toBeUndefined();
    });
  });

  describe("buildEnd", () => {
    let entry = "/project/app/entry.rsc.tsx";

    function buildEnd(
      graph: Record<string, string[]>,
      serverRefKeys: string[] = [],
    ) {
      return (createPlugin(true, serverRefKeys).buildEnd as Function).call({
        environment: { mode: "build", name: "rsc" },
        resolve: async (id: string) => ({ id }),
        getModuleInfo: (id: string) =>
          graph[id] ? { importedIds: graph[id] } : null,
        error(message: string) {
          throw new Error(message);
        },
      });
    }

    test("errors if another plugin registered a server reference", async () => {
      await expect(
        buildEnd({ [entry]: ["\0flag"] }, ["/project/app/custom-ref.ts"]),
      ).rejects.toThrow(/app\/custom-ref\.ts/);
    });

    test("accepts an entry that imports the config value transitively", async () => {
      await expect(
        buildEnd({ [entry]: ["wrapper"], wrapper: [entry, "\0flag"] }),
      ).resolves.toBeUndefined();
    });

    test("errors if only an unrelated module imports the config value", async () => {
      await expect(
        buildEnd({ [entry]: ["routes"], routes: [], route: ["\0flag"] }),
      ).rejects.toThrow(/app\/entry\.rsc\.tsx must opt out/);
    });
  });

  test("is a no-op when enabled", async () => {
    let plugin = createPlugin(false, ["/project/app/actions.ts"]);
    let resolveId = plugin.resolveId as Function;
    let load = plugin.load as Function;
    let transform = plugin.transform as Function;
    let buildEnd = plugin.buildEnd as Function;
    let error = jest.fn();

    expect(
      resolveId.call({ error }, "virtual:vite-rsc/server-references"),
    ).toBeUndefined();
    expect(
      load.call({ error }, "\0virtual:vite-rsc/server-references"),
    ).toBeUndefined();
    expect(
      load.call(
        { error },
        "\0virtual:vite-rsc/reference-validation?type=server&id=foo",
      ),
    ).toBeUndefined();
    await expect(
      transform.call(
        { error },
        `"use server";\nexport async function act() {}`,
        "/project/app/actions.ts",
      ),
    ).resolves.toBeUndefined();
    await expect(
      buildEnd.call({
        environment: { mode: "build", name: "rsc" },
        getModuleInfo: () => ({}),
        error,
      }),
    ).resolves.toBeUndefined();
    expect(error).not.toHaveBeenCalled();
  });
});
