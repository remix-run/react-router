import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { decode, encode } from "../../vendor/turbo-stream-v2/turbo-stream";
import {
  Deferred,
  type EncodePlugin,
} from "../../vendor/turbo-stream-v2/utils";

async function quickDecode<T = unknown>(stream: ReadableStream<Uint8Array>) {
  const decoded = await decode(stream);
  await decoded.done;
  return decoded.value as T;
}

async function readStreamToString(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = "";

  let chunk = await reader.read();
  while (!chunk.done) {
    text += decoder.decode(chunk.value, { stream: true });
    chunk = await reader.read();
  }

  text += decoder.decode();
  reader.releaseLock();
  return text;
}

describe("decoding", () => {
  function stream(input: unknown) {
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(`${JSON.stringify(input)}\n`),
        );
        controller.close();
      },
    });
  }

  const invalidIndices = [
    "1",
    "value",
    null,
    true,
    {},
    [],
    ["1"],
    "length",
    "constructor",
    "__proto__",
    ["__proto__"],
    -8,
    0.5,
    2,
    100,
    Number.MAX_SAFE_INTEGER + 1,
  ];

  describe.each(["P", "Z"])("%s references", (type) => {
    test.each([...invalidIndices, -1, -2, -7, 1].map((index) => [index]))(
      "rejects invalid index %j",
      async (index) => {
        await expect(decode(stream([[type, index]]))).rejects.toThrow(
          SyntaxError,
        );
      },
    );
  });

  describe.each<{
    name: string;
    payload: (index: unknown) => unknown;
  }>([
    { name: "array element", payload: (index) => [[1, index], "value"] },
    { name: "object value", payload: (index) => [{ _1: index }, "key"] },
    {
      name: "null-prototype object value",
      payload: (index) => [["N", { _1: index }], "key"],
    },
    { name: "set element", payload: (index) => [["S", index]] },
    { name: "map key", payload: (index) => [["M", index, 1], "value"] },
    { name: "map value", payload: (index) => [["M", 1, index], "key"] },
    { name: "plugin argument", payload: (index) => [["Custom", index]] },
  ])("$name references", ({ payload }) => {
    test.each(invalidIndices.map((index) => [index]))(
      "rejects invalid index %j",
      async (index) => {
        await expect(
          decode(stream(payload(index)), {
            plugins: [(_type, value) => ({ value })],
          }),
        ).rejects.toThrow(SyntaxError);
      },
    );
  });

  test.each(["_NaN", "_0.5", "_100"])(
    "rejects invalid object key reference %s",
    async (key) => {
      await expect(decode(stream([{ [key]: 1 }, "value"]))).rejects.toThrow(
        SyntaxError,
      );
    },
  );

  test.each(["name", "constructor", "__proto__"])(
    "decodes object keys using property-key coercion (%s)",
    async (key) => {
      const output = await quickDecode<Record<string, unknown>>(
        stream([{ _1: 3 }, [2], key, { _4: 5 }, "nested", "value"]),
      );
      expect(Object.getPrototypeOf(output)).toBe(Object.prototype);
      expect(Object.getOwnPropertyDescriptor(output, key)).toEqual({
        value: { nested: "value" },
        enumerable: true,
        configurable: true,
        writable: true,
      });
      expect(output.nested).toBeUndefined();
    },
  );
});

describe.each(["name", "toString", "constructor", "__proto__", ""])(
  "object property %j",
  (key) => {
    test.each([null, undefined, 1, "data", { nested: "value" }])(
      "round trips an own property with value %j",
      async (value) => {
        const input = { [key]: value, other: "value" };
        const output = await quickDecode(encode(input));
        expect(Object.getPrototypeOf(output)).toBe(Object.prototype);
        expect(Object.getOwnPropertyDescriptor(output, key)).toEqual({
          value,
          enumerable: true,
          configurable: true,
          writable: true,
        });
        expect(output).toEqual(input);
        expect(JSON.stringify(output)).toBe(JSON.stringify(input));
      },
    );
  },
);

test("should encode and decode undefined", async () => {
  const input = undefined;
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode null", async () => {
  const input = null;
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode boolean", async () => {
  const input = true;
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);

  const input2 = false;
  const output2 = await quickDecode(encode(input2));
  expect(output2).toEqual(input2);
});

test("should encode and decode number", async () => {
  const input = 42;
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode string", async () => {
  const input = "Hello World";
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode Date", async () => {
  const input = new Date();
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode invalid Date", async () => {
  const input = new Date("invalid");
  const output = await quickDecode<Date>(encode(input));
  expect(isNaN(input.getTime())).toBe(true);
  expect(isNaN(output.getTime())).toBe(true);
});

test("should encode and decode NaN", async () => {
  const input = NaN;
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode Number.NaN", async () => {
  const input = Number.NaN;
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode Infinity", async () => {
  const input = Infinity;
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode -Infinity", async () => {
  const input = -Infinity;
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode -0", async () => {
  const input = -0;
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode BigInt", async () => {
  const input = BigInt(42);
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode RegExp", async () => {
  const input = /foo/g;
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode Symbol", async () => {
  const input = Symbol.for("foo");
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode URL", async () => {
  const input = new URL("https://example.com");
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode object with null prototype", async () => {
  const input = Object.create(null);
  input.foo = "bar";
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode Map", async () => {
  const input = new Map([
    ["foo", "bar"],
    ["baz", "qux"],
  ]);
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should maintain order of Map entries", async () => {
  const input = new Map([
    ["foo", "bar"],
    ["baz", "qux"],
  ]);
  const output = await quickDecode(encode(input));
  expect(Array.from(output as typeof input)).toEqual(Array.from(input));
});

test("should encode and decode empty Map", async () => {
  const input = new Map();
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode Set", async () => {
  const input = new Set(["foo", "bar"]);
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should maintain order of Set entries", async () => {
  const input = new Set(["foo", "bar"]);
  const output = await quickDecode(encode(input));
  expect(Array.from(output as typeof input)).toEqual(Array.from(input));
});

test("should encode and decode empty Set", async () => {
  const input = new Set();
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode an Error", async () => {
  const input = new Error("foo");
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode an EvalError", async () => {
  const input = new EvalError("foo");
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
  expect((output as EvalError).name).toEqual("EvalError");
});

test("should encode and decode array", async () => {
  const input = [1, 2, 3];
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode array with holes", async () => {
  // eslint-disable-next-line
  const input = [1, , 3];
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode object", async () => {
  const input = { foo: "bar" };
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode large payload", async () => {
  const input: unknown[] = [];
  for (let i = 0; i < 100000; i++) {
    input.push({
      [Math.random().toString(36).slice(2)]: Math.random()
        .toString(36)
        .slice(2),
    });
  }
  const output = await quickDecode(encode(input));
  expect(output).toEqual(input);
});

test("should encode and decode object maintaining property order for re-used keys", async () => {
  const input = [
    { a: "a value 1", b: "b value" },
    { c: "c value", a: "a value 2" },
  ];
  const output = await quickDecode(encode(input));
  expect(JSON.stringify(output)).toEqual(JSON.stringify(input));
});

test("should encode and decode null prototype object maintaining property order for re-used keys", async () => {
  const input = Object.create(null);
  const test1 = Object.create(null);
  test1.a = "a value 1";
  test1.b = "b value";
  input.test1 = test1;
  const test2 = Object.create(null);
  test2.c = "c value";
  test2.a = "a value 2";
  input.test2 = test2;

  const output = await quickDecode(encode(input));
  expect(JSON.stringify(output)).toEqual(JSON.stringify(input));
});

test("should encode and decode object and dedupe object key, value, and promise value", async () => {
  const input = { foo: "bar", bar: "bar", baz: Promise.resolve("bar") };
  const output = await quickDecode(encode(input));
  const { baz: bazResult, ...partialResult } = output as typeof input;
  const { baz: bazInput, ...partialInput } = input;

  expect(partialResult).toEqual(partialInput);
  expect(await bazResult).toEqual(await bazInput);

  const encoded = await readStreamToString(encode(input));
  expect(Array.from(encoded.matchAll(/"foo"/g))).toHaveLength(1);
  expect(Array.from(encoded.matchAll(/"bar"/g))).toHaveLength(1);
  expect(Array.from(encoded.matchAll(/"baz"/g))).toHaveLength(1);
});

test("should encode and decode object with undefined", async () => {
  const input = { foo: undefined };
  const output = (await quickDecode(encode(input))) as typeof input;
  expect(output).toEqual(input);
  expect("foo" in output).toBe(true);
});

test("should encode and decode promise", async () => {
  const input = Promise.resolve("foo");
  const decoded = await decode(encode(input));
  expect(decoded.value).toBeInstanceOf(Promise);
  expect(await decoded.value).toEqual(await input);
  await decoded.done;
  expect(decoded.value).toMatchObject({ status: "fulfilled", value: "foo" });
});

test("should encode and decode subsequent null from promise in object value", async () => {
  const input = { root: null, promise: Promise.resolve(null) };
  const decoded = await decode(encode(input));
  const value = decoded.value as typeof input;
  expect(await value.promise).toEqual(await input.promise);
  await decoded.done;
});

test("should encode and decode subsequent undefined from promise in object value", async () => {
  const input = { root: undefined, promise: Promise.resolve(undefined) };
  const decoded = await decode(encode(input));
  const value = decoded.value as typeof input;
  expect(await value.promise).toEqual(await input.promise);
  await decoded.done;
});

test("should encode and decode rejected promise", async () => {
  const input = Promise.reject(new Error("foo"));
  const decoded = await decode(encode(input));
  expect(decoded.value).toBeInstanceOf(Promise);
  await expect(decoded.value).rejects.toEqual(
    await input.catch((reason) => reason),
  );
  await decoded.done;
  expect(decoded.value).toMatchObject({
    status: "rejected",
    reason: new Error("foo"),
  });
});

test("should encode and decode object with promises as values", async () => {
  const input = { foo: Promise.resolve("bar") };
  const decoded = await decode(encode(input));
  const value = decoded.value as typeof input;
  expect(value).toEqual({ foo: expect.any(Promise) });
  expect(await value.foo).toEqual(await input.foo);
  await decoded.done;
});

test("should encode and decode object with rejected promise", async () => {
  const input = { foo: Promise.reject(new Error("bar")) };
  const decoded = await decode(encode(input));
  const value = decoded.value as typeof input;
  expect(value.foo).toBeInstanceOf(Promise);
  await expect(value.foo).rejects.toEqual(
    await input.foo.catch((reason) => reason),
  );
  return decoded.done;
});

test("should encode and decode set with promises as values", async () => {
  const prom = Promise.resolve("foo");
  const input = new Set([prom, prom]);
  const decoded = await decode(encode(input));
  const value = decoded.value as typeof input;
  expect(value).toEqual(new Set([expect.any(Promise)]));
  const proms = Array.from(value);
  expect(await proms[0]).toEqual(await Array.from(input)[0]);
  await decoded.done;
});

test("should encode and decode custom type", async () => {
  class Custom {
    child: Custom | undefined;
    constructor(public foo: string) {}
  }
  const input = new Custom("bar");
  input.child = new Custom("baz");

  const decoder = jest.fn((type, foo, child) => {
    if (type === "Custom") {
      const value = new Custom(foo as string);
      value.child = child as Custom | undefined;
      return { value };
    }
  });

  const encoder = jest.fn((value) => {
    if (value instanceof Custom) {
      return ["Custom", value.foo, value.child];
    }
  });

  const decoded = await decode(
    encode(input, {
      plugins: [encoder as EncodePlugin],
    }),
    {
      plugins: [decoder],
    },
  );
  const value = decoded.value as Custom;
  expect(value).toBeInstanceOf(Custom);
  expect(value.foo).toEqual(input.foo);
  expect(value.child).toBeInstanceOf(Custom);
  expect(value.child?.foo).toEqual(input.child.foo);

  expect(encoder.mock.calls.length).toBe(2);
  expect(decoder.mock.calls.length).toBe(2);
});

test("should encode and decode custom type when nested alongside Promise", async () => {
  class Custom {
    constructor(public foo: string) {}
  }
  const input = {
    number: 1,
    array: [2, "foo", 3],
    set: new Set(["bar", "baz"]),
    custom: new Custom("qux"),
    promise: Promise.resolve("resolved"),
  };
  const decoded = (await decode(
    encode(input, {
      plugins: [
        (value) => {
          if (value instanceof Custom) {
            return ["Custom", value.foo];
          }
        },
      ],
    }),
    {
      plugins: [
        (type, foo) => {
          if (type === "Custom") {
            return { value: new Custom(foo as string) };
          }
        },
      ],
    },
  )) as unknown as {
    value: {
      number: number;
      array: [];
      set: Set<string>;
      custom: Custom;
      promise: Promise<string>;
    };
  };
  expect(decoded.value.number).toBe(input.number);
  expect(decoded.value.array).toEqual(input.array);
  expect(decoded.value.set).toEqual(input.set);
  expect(decoded.value.custom).toBeInstanceOf(Custom);
  expect(decoded.value.custom.foo).toBe("qux");
  expect(await decoded.value.promise).toBe("resolved");
});

test("should allow plugins to encode and decode functions", async () => {
  const input = () => "foo";
  const decoded = await decode(
    encode(input, {
      plugins: [
        (value) => {
          if (typeof value === "function") {
            return ["Function"];
          }
        },
      ],
    }),
    {
      plugins: [
        (type) => {
          if (type === "Function") {
            return { value: () => "foo" };
          }
        },
      ],
    },
  );
  expect(decoded.value).toBeInstanceOf(Function);
  expect((decoded.value as typeof input)()).toBe("foo");
  await decoded.done;
});

test("should allow postPlugins to handle values that would otherwise throw", async () => {
  class Class {}
  const input = {
    func: () => null,
    class: new Class(),
  };
  const decoded = await decode(
    encode(input, {
      postPlugins: [
        (value) => {
          return ["u"];
        },
      ],
    }),
    {
      plugins: [
        (type) => {
          if (type === "u") {
            return { value: undefined };
          }
        },
      ],
    },
  );
  expect(decoded.value).toEqual({ func: undefined, class: undefined });
  await decoded.done;
});

test("should propagate abort reason to deferred promises for sync resolved promise", async () => {
  const abortController = new AbortController();
  const reason = new Error("reason");
  abortController.abort(reason);
  const decoded = await decode(
    encode(Promise.resolve("foo"), { signal: abortController.signal }),
  );
  await expect(decoded.value).rejects.toEqual(reason);
});

test("should propagate abort reason to deferred promises for async resolved promise", async () => {
  const abortController = new AbortController();
  const deferred = new Deferred();
  const reason = new Error("reason");
  const decoded = await decode(
    encode(deferred.promise, { signal: abortController.signal }),
  );
  abortController.abort(reason);
  await expect(decoded.value).rejects.toEqual(reason);
});

test("should encode and decode objects with multiple promises resolving to the same values", async () => {
  const input = {
    foo: Promise.resolve("baz"),
    bar: Promise.resolve("baz"),
  };

  const decoded = await decode(encode(input));
  const value = decoded.value as typeof input;
  expect(value).toEqual({
    foo: expect.any(Promise),
    bar: expect.any(Promise),
  });
  expect(await value.foo).toEqual(await input.foo);
  expect(await value.bar).toEqual(await input.bar);
  await decoded.done;

  // Ensure we aren't duplicating values in the stream
  const encoded = await readStreamToString(encode(input));
  expect(Array.from(encoded.matchAll(/"baz"/g))).toHaveLength(1);
});

test("should encode and decode objects with reused values", async () => {
  const input = {
    foo: Promise.resolve({ use: "baz" }),
    bar: Promise.resolve("baz"),
    data: Promise.resolve({ quux: "quux" }),
  };

  const decoded = await decode(encode(input));
  const value = decoded.value as typeof input;
  expect(value).toEqual({
    foo: expect.any(Promise),
    bar: expect.any(Promise),
    data: expect.any(Promise),
  });
  expect(await value.foo).toEqual(await input.foo);
  expect(await value.bar).toEqual(await input.bar);
  expect(await value.data).toEqual(await input.data);

  // Ensure we aren't duplicating values in the stream
  const encoded = await readStreamToString(encode(input));
  expect(Array.from(encoded.matchAll(/"baz"/g))).toHaveLength(1);
  await decoded.done;
});

test("should encode and decode objects with multiple promises rejecting to the same values", async () => {
  const err = new Error("baz");
  const input = {
    foo: Promise.reject(err),
    bar: Promise.reject(err),
  };

  const decoded = await decode(encode(input));
  const value = decoded.value as typeof input;
  expect(value).toEqual({
    foo: expect.any(Promise),
    bar: expect.any(Promise),
  });
  await expect(value.foo).rejects.toEqual(err);
  await expect(value.bar).rejects.toEqual(err);
  await decoded.done;

  // Ensure we aren't duplicating values in the stream
  const encoded = await readStreamToString(encode(input));
  expect(Array.from(encoded.matchAll(/"baz"/g))).toHaveLength(1);
});

test("should allow many nested promises without a memory leak", async () => {
  const depth = 2000;
  type Nested = { i: number; next: Promise<Nested> | null };
  const input: Nested = { i: 0, next: null };
  let current: Nested = input;
  for (let i = 1; i < depth; i++) {
    const next = { i, next: null };
    current.next = Promise.resolve(next);
    current = next;
  }

  const decoded = await decode(encode(input));
  let currentDecoded: Nested = decoded.value as Nested;
  while (currentDecoded.next) {
    currentDecoded = await currentDecoded.next;
  }
  expect(currentDecoded.i).toBe(depth - 1);
  await decoded.done;
});

test.each(["immediately", "after the first chunk"])(
  "should handle nested deferred rejections when cancelled %s",
  async (when) => {
    const outer = new Deferred();
    const inner = new Deferred();
    const onComplete = jest.fn();
    const stream = encode({ outer: outer.promise }, { onComplete });

    if (when === "after the first chunk") {
      const reader = stream.getReader();
      await reader.read();
      reader.releaseLock();
    }
    await stream.cancel();

    outer.resolve({ inner: inner.promise });
    // Let the encoder discover the nested promise before it rejects.
    await new Promise((resolve) => setTimeout(resolve, 0));
    inner.reject(new Error("Nested deferred rejection"));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onComplete).toHaveBeenCalledTimes(1);
  },
);

test("should finish cancelled deferred encoding when aborted", async () => {
  const abortController = new AbortController();
  const onComplete = jest.fn();
  const stream = encode(new Deferred().promise, {
    signal: abortController.signal,
    onComplete,
  });
  const reader = stream.getReader();
  await reader.read();
  await reader.cancel();
  reader.releaseLock();

  expect(onComplete).not.toHaveBeenCalled();
  abortController.abort(new Error("Server Timeout"));
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(onComplete).toHaveBeenCalledTimes(1);
});

test("should encode large payload", async () => {
  const input = createDeeplyNestedObject();
  await readStreamToString(encode(input));
  expect(true).toBe(true);
});

test("should encode and decode large payload and yield the event loop", async () => {
  const input = createDeeplyNestedObject();
  let i = 0;
  let interval = setInterval(() => i++, 0);
  const decoded = await decode(encode(input));

  clearInterval(interval);
  expect(i > 0).toBe(true);

  let currentInput: Nested | null = input;
  let currentDecoded = decoded.value as Nested | null;

  while (currentInput && currentDecoded) {
    expect(currentDecoded.value).toBe(currentInput.value);
    currentInput = currentInput.next;
    currentDecoded = currentDecoded.next;
  }

  expect(currentInput).toBeNull();
  expect(currentDecoded).toBeNull();

  await decoded.done;
});

describe("decoder completion errors", () => {
  const failures = [
    ["TypeError", { name: "TypeError", message: "network error" }],
    ["AbortError", { name: "AbortError", message: "stream aborted" }],
    [
      "unknown",
      { name: "Error", message: "Deferred ID 999 not found in stream" },
    ],
    ["parse", { name: "SyntaxError", message: "" }],
  ] as const;

  test.each(failures)(
    "handles ignored completion after %s",
    async (failure) => {
      const { stdout, stderr } = await promisify(execFile)(process.execPath, [
        fileURLToPath(new URL("./turbo-stream-rejection.cjs", import.meta.url)),
        failure,
        "ignored",
      ]);
      expect(stderr).toBe("");
      expect(JSON.parse(stdout)).toEqual({
        hasDeferred: true,
        done: "ignored",
        deferred: "ignored",
        unhandled: [],
      });
    },
  );

  test.each(failures)(
    "rejects observed completion and deferred value after %s",
    async (failure, error) => {
      const { stdout, stderr } = await promisify(execFile)(process.execPath, [
        fileURLToPath(new URL("./turbo-stream-rejection.cjs", import.meta.url)),
        failure,
        "observed",
      ]);
      expect(stderr).toBe("");
      expect(JSON.parse(stdout)).toEqual({
        hasDeferred: true,
        done: error,
        deferred: error,
        unhandled: [],
      });
    },
  );
});

type Nested = { value: number; next: Nested | null };
function createDeeplyNestedObject(): Nested {
  const depth = 100000;
  let current = { value: 0, next: null as any };
  for (let i = 1; i < depth; i++) {
    current = { value: i, next: current };
  }
  return current;
}

describe("aborted streams", () => {
  function createAbortedStream(bytes: Uint8Array, splitAt?: number) {
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(splitAt == null ? bytes : bytes.slice(0, splitAt));
        setTimeout(
          () =>
            controller.error(
              new DOMException("BodyStreamBuffer was aborted", "AbortError"),
            ),
          10,
        );
      },
    });
  }

  async function collectUnhandledRejections(fn: () => Promise<void>) {
    let unhandled: unknown[] = [];
    let onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      await fn();
      await new Promise((r) => setTimeout(r, 50));
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
    return unhandled;
  }

  test("does not leave unhandled rejections when the stream errors after the value is decoded", async () => {
    let bytes = new Uint8Array(
      await new Response(encode({ a: 1 })).arrayBuffer(),
    );
    let unhandled = await collectUnhandledRejections(async () => {
      let decoded = await decode(createAbortedStream(bytes));
      expect(decoded.value).toEqual({ a: 1 });
    });
    expect(unhandled).toEqual([]);
  });

  test("does not leave unhandled rejections for unconsumed deferred values", async () => {
    let deferred = new Deferred<string>();
    let encoded = encode({ a: 1, b: deferred.promise });
    let reader = encoded.getReader();
    // Only read the initial chunk so the deferred value never arrives
    let { value } = await reader.read();
    reader.cancel();

    let unhandled = await collectUnhandledRejections(async () => {
      let decoded = await decode(createAbortedStream(value!));
      expect((decoded.value as any).a).toBe(1);
    });
    expect(unhandled).toEqual([]);
  });

  test("still rejects `done` and deferred values for consumers that await them", async () => {
    let deferred = new Deferred<string>();
    let encoded = encode({ b: deferred.promise });
    let reader = encoded.getReader();
    let { value } = await reader.read();
    reader.cancel();

    let decoded = await decode(createAbortedStream(value!));
    await expect(decoded.done).rejects.toThrow("BodyStreamBuffer was aborted");
    await expect((decoded.value as any).b).rejects.toThrow(
      "BodyStreamBuffer was aborted",
    );
  });

  test("rejects `done` for decode errors on a stream that stays open", async () => {
    // A malformed deferred line on a healthy stream that never closes
    let encoder = new TextEncoder();
    let stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('[{"_1":2},"b",["P",2]]\n'));
        controller.enqueue(encoder.encode("P999:[1]\n"));
      },
    });

    let decoded = await decode(stream);
    await expect(decoded.done).rejects.toThrow(
      "Deferred ID 999 not found in stream",
    );
  });
});
