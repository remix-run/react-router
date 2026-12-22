import {
  disableServerFunctionsPlugin,
  findUseServerDirective,
} from "../vite/rsc/disable-server-functions";

describe("findUseServerDirective", () => {
  test("detects module-level 'use server' directives", () => {
    expect(
      findUseServerDirective(
        `"use server";\nexport async function act() {}`,
        "/app/actions.ts",
      ),
    ).toEqual({ line: 1, column: 0 });

    expect(
      findUseServerDirective(
        `"use strict";\n'use server';\nexport async function act() {}`,
        "/app/actions.js",
      ),
    ).toEqual({ line: 2, column: 0 });

    expect(
      findUseServerDirective(
        `// leading comment\n"use client";\n"use server";\nexport default function A() { return <div />; }`,
        "/app/route.tsx",
      ),
    ).toEqual({ line: 3, column: 0 });
  });

  test("detects inline 'use server' directives in functions", () => {
    expect(
      findUseServerDirective(
        `export function Page() {\n  async function save(data: FormData) {\n    "use server";\n  }\n  return <form action={save} />;\n}`,
        "/app/routes/home.tsx",
      ),
    ).toEqual({ line: 3, column: 4 });

    expect(
      findUseServerDirective(
        `export const fn = async (x: string) => {\n  'use server';\n  return x;\n};`,
        "/app/utils.ts",
      ),
    ).toEqual({ line: 2, column: 2 });

    expect(
      findUseServerDirective(
        `export const obj = {\n  async run() {\n    "use server";\n  }\n};`,
        "/app/obj.ts",
      ),
    ).toEqual({ line: 3, column: 4 });

    expect(
      findUseServerDirective(
        `export class Service {\n  static async run() {\n    "use server";\n  }\n}`,
        "/app/service.ts",
      ),
    ).toEqual({ line: 3, column: 4 });
  });

  test("ignores non-directive occurrences of 'use server'", () => {
    expect(
      findUseServerDirective(
        `// "use server"\n/* 'use server' */\nexport const label = "use server";\nconsole.log('use server');`,
        "/app/constants.ts",
      ),
    ).toBeNull();

    // After a non-directive statement, a bare string is not a directive prologue
    expect(
      findUseServerDirective(
        `const x = 1;\n"use server";\nexport { x };`,
        "/app/not-prologue.ts",
      ),
    ).toBeNull();

    // Non-function BlockStatement should not match
    expect(
      findUseServerDirective(
        `export function test() {\n  if (true) {\n    "use server";\n  }\n}`,
        "/app/block.ts",
      ),
    ).toBeNull();

    expect(
      findUseServerDirective(
        `"use client";\nexport function Counter() { return <button />; }`,
        "/app/counter.tsx",
      ),
    ).toBeNull();
  });
});

describe("disableServerFunctionsPlugin", () => {
  function createPlugin(disabled: boolean, serverRefKeys: string[] = []) {
    return disableServerFunctionsPlugin({
      isDisabled: () => disabled,
      getRootDirectory: () => "/project",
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

  test("errors in transform for app and node_modules files containing 'use server'", () => {
    let plugin = createPlugin(true);
    let transform = plugin.transform as Function;
    let error = jest.fn((msg: string) => {
      throw new Error(msg);
    });

    expect(() =>
      transform.call(
        { error },
        `"use server";\nexport async function act() {}`,
        "/project/app/actions.ts",
      ),
    ).toThrow(/app\/actions\.ts:1:1/);

    expect(() =>
      transform.call(
        { error },
        `"use server";\nexport async function act() {}`,
        "/project/node_modules/some-pkg/actions.js",
      ),
    ).toThrow(/node_modules\/some-pkg\/actions\.js:1:1/);
  });

  test("errors in buildEnd if any server reference was registered by another plugin", () => {
    let plugin = createPlugin(true, ["/project/app/custom-ref.ts"]);
    let buildEnd = plugin.buildEnd as Function;
    let error = jest.fn((msg: string) => {
      throw new Error(msg);
    });

    expect(() =>
      buildEnd.call({
        environment: { mode: "build", name: "rsc" },
        error,
      }),
    ).toThrow(/app\/custom-ref\.ts/);
  });

  test("is a no-op when enabled", () => {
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
    expect(
      transform.call(
        { error },
        `"use server";\nexport async function act() {}`,
        "/project/app/actions.ts",
      ),
    ).toBeUndefined();
    expect(
      buildEnd.call({
        environment: { mode: "build", name: "rsc" },
        error,
      }),
    ).toBeUndefined();
    expect(error).not.toHaveBeenCalled();
  });
});
