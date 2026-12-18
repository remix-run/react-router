/**
 * @jest-environment node
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import { PassThrough, Writable } from "node:stream";
import { fileURLToPath } from "node:url";

import {
  createReadableStreamFromReadable,
  writeAsyncIterableToWritable,
  writeReadableStreamToWritable,
} from "../stream";

function createBackpressureSamplingWritable(
  highWaterMark: number,
  writeDelayMs: number,
) {
  let writable: Writable = new Writable({
    highWaterMark,
    write(_chunk, _encoding, callback) {
      setTimeout(callback, writeDelayMs);
    },
  });

  let maxBufferedLength = 0;
  let originalWrite = writable.write.bind(writable);
  writable.write = function (chunk: any, ...rest: any[]) {
    let result = originalWrite(chunk, ...rest);
    maxBufferedLength = Math.max(maxBufferedLength, writable.writableLength);
    return result;
  } as typeof writable.write;

  return {
    writable,
    getMaxBufferedLength: () => maxBufferedLength,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timeout: ReturnType<typeof setTimeout>;
  let timeoutPromise = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new Error("Timed out")), ms);
  });

  return Promise.race([promise, timeoutPromise]).finally(() =>
    clearTimeout(timeout),
  );
}

function runFixtureProcess(
  fixtureName: string,
  nodeArgs: string[] = [],
  fixtureArgs: string[] = [],
) {
  let fixture = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "fixtures",
    fixtureName,
  );
  let result = spawnSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--no-warnings",
      ...nodeArgs,
      fixture,
      ...fixtureArgs,
    ],
    { encoding: "utf8", timeout: 5_000 },
  );

  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

let survivedProcess = {
  status: 0,
  signal: null,
  stdout: "process survived\n",
  stderr: "",
};

describe("writeReadableStreamToWritable", () => {
  it("respects writable backpressure", async () => {
    let highWaterMark = 16;
    let chunkSize = 8;
    let numChunks = 100;
    let { writable, getMaxBufferedLength } = createBackpressureSamplingWritable(
      highWaterMark,
      5,
    );

    let readable = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < numChunks; i++) {
          controller.enqueue(new Uint8Array(chunkSize));
        }
        controller.close();
      },
    });

    await writeReadableStreamToWritable(readable, writable);

    expect(getMaxBufferedLength()).toBeLessThanOrEqual(
      highWaterMark + chunkSize,
    );
  });

  it("rejects if the writable errors while waiting for the next chunk", async () => {
    let writableError = new Error("Writable failed");
    let writable = new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    });
    let readable = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(1));
      },
    });

    let writePromise = writeReadableStreamToWritable(readable, writable);

    setTimeout(() => writable.destroy(writableError), 10);

    await expect(withTimeout(writePromise, 100)).rejects.toThrow(
      "Writable failed",
    );
  });

  it("does not crash when a destination writable closes mid-stream", () => {
    expect(runFixtureProcess("stream-closed-writable.ts")).toEqual(
      survivedProcess,
    );
  });

  it("does not crash when a destination close cancels a Node readable", () => {
    expect(runFixtureProcess("stream-cancelled-node-readable.ts")).toEqual(
      survivedProcess,
    );
  });

  it("does not crash while a destroyed writable has an error pending", () => {
    expect(runFixtureProcess("stream-pending-writable-error.ts")).toEqual(
      survivedProcess,
    );
  });

  it("does not retain each chunk while waiting for the next one", () => {
    expect(
      runFixtureProcess("stream-race-memory.ts", ["--expose-gc"], ["readable"]),
    ).toEqual(survivedProcess);
  });

  it("does not crash when a producer closes the writable and rejects synchronously", () => {
    expect(
      runFixtureProcess(
        "stream-synchronous-producer-error.ts",
        ["--unhandled-rejections=strict"],
        ["readable"],
      ),
    ).toEqual(survivedProcess);
  });
});

describe("writeAsyncIterableToWritable", () => {
  it("does not retain each chunk while waiting for the next one", () => {
    expect(
      runFixtureProcess("stream-race-memory.ts", ["--expose-gc"], ["iterable"]),
    ).toEqual(survivedProcess);
  });

  it("does not crash when a producer closes the writable and rejects synchronously", () => {
    expect(
      runFixtureProcess(
        "stream-synchronous-producer-error.ts",
        ["--unhandled-rejections=strict"],
        ["iterable"],
      ),
    ).toEqual(survivedProcess);
  });

  it("respects writable backpressure", async () => {
    let highWaterMark = 16;
    let chunkSize = 8;
    let numChunks = 100;
    let { writable, getMaxBufferedLength } = createBackpressureSamplingWritable(
      highWaterMark,
      5,
    );

    async function* chunks() {
      for (let i = 0; i < numChunks; i++) {
        yield new Uint8Array(chunkSize);
      }
    }

    await writeAsyncIterableToWritable(chunks(), writable);

    expect(getMaxBufferedLength()).toBeLessThanOrEqual(
      highWaterMark + chunkSize,
    );
  });

  it("rejects if the writable closes while waiting for the next chunk", async () => {
    let writable = new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    });

    async function* chunks() {
      yield new Uint8Array(1);
      await new Promise<never>(() => {});
    }

    let writePromise = writeAsyncIterableToWritable(chunks(), writable);

    setTimeout(() => writable.destroy(), 10);

    await expect(withTimeout(writePromise, 100)).rejects.toThrow(
      "Writable closed before stream finished",
    );
  });
});

describe("createReadableStreamFromReadable", () => {
  async function readAllChunks(stream: ReadableStream<Uint8Array>) {
    let reader = stream.getReader();
    let chunks: Uint8Array[] = [];
    while (true) {
      let { done, value } = await reader.read();
      if (done) {
        break;
      }
      chunks.push(value);
    }
    return chunks;
  }

  it("coalesces small chunks written in the same tick", async () => {
    let source = new PassThrough();
    let stream = createReadableStreamFromReadable(source);

    for (let i = 0; i < 1000; i++) {
      source.write("x");
    }
    source.end();

    let chunks = await readAllChunks(stream);
    expect(Buffer.concat(chunks).toString()).toBe("x".repeat(1000));
    expect(chunks.length).toBeLessThan(10);
  });

  it("flushes a small chunk without waiting for more data or end", async () => {
    let source = new PassThrough();
    let stream = createReadableStreamFromReadable(source);
    let reader = stream.getReader();

    source.write("hello");

    let { done, value } = await withTimeout(reader.read(), 100);
    expect(done).toBe(false);
    expect(Buffer.from(value!).toString()).toBe("hello");

    source.end();
    await reader.read();
  });

  it("flushes buffered chunks when the source ends", async () => {
    let source = new PassThrough();
    let stream = createReadableStreamFromReadable(source);

    source.write("a");
    source.write("b");
    source.end("c");

    let chunks = await readAllChunks(stream);
    expect(Buffer.concat(chunks).toString()).toBe("abc");
  });

  it("does not crash when cancelling a file that fails to open", () => {
    expect(runFixtureProcess("stream-cancelled-missing-file.ts")).toEqual(
      survivedProcess,
    );
  });
});
