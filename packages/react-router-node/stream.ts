import type { Readable, Writable } from "node:stream";
import { Stream } from "node:stream";

export async function writeReadableStreamToWritable(
  stream: ReadableStream,
  writable: Writable,
) {
  let reader = stream.getReader();
  let flushable = writable as { flush?: Function };
  let writableError = monitorWritableError(writable);

  try {
    while (true) {
      writableError.throwIfClosed();

      let { done, value } = await writableError.race(reader.read());

      if (done) {
        writable.end();
        break;
      }

      writableError.throwIfClosed();

      let canContinueWriting = writable.write(value);
      if (typeof flushable.flush === "function") {
        flushable.flush();
      }

      if (!canContinueWriting) {
        await waitForDrain(writable, writableError);
      }
    }
  } catch (error: unknown) {
    try {
      reader
        .cancel(error instanceof WritableClosedError ? undefined : error)
        .catch(() => {});
    } catch {
      // Ignore cancellation errors so we preserve the original write failure.
    }
    destroyWritable(writable, error as Error);
    throw error;
  } finally {
    writableError.cleanup();
    try {
      reader.releaseLock();
    } catch {
      // Ignore release errors so we preserve the original write failure.
    }
  }
}

interface WritableErrorMonitor {
  cleanup(): void;
  race<T>(promise: Promise<T>): Promise<T>;
  throwIfClosed(): void;
}

class WritableClosedError extends Error {}

function destroyWritable(writable: Writable, error: Error) {
  if (error instanceof WritableClosedError || writable.destroyed) {
    return;
  }

  // The write promise carries this error to the caller. Also consume the
  // asynchronous error event from destroy so it cannot crash the process
  // after the writable error monitor has been cleaned up.
  writable.once("error", () => {});
  writable.destroy(error);
}

function monitorWritableError(writable: Writable): WritableErrorMonitor {
  let writableStartedDestroyed = writable.destroyed;
  let settled = false;
  let writableErrorEmitted = false;
  let writableError: Error | undefined;
  let pendingRejections = new Set<(error: Error) => void>();

  function cleanup() {
    // `destroy(error)` sets these properties before a potentially async
    // destroy callback emits the error, so keep listening during that gap.
    if (
      !writableStartedDestroyed &&
      writable.destroyed &&
      writable.errored &&
      !writableErrorEmitted
    ) {
      return;
    }

    writable.off("error", onError);
    writable.off("close", onClose);
  }

  function reject(error: Error) {
    if (settled) {
      return;
    }

    settled = true;
    writableError = error;
    cleanup();

    // Reject every waiter created so far, then drop the references so a
    // long-lived monitor cannot retain them.
    let rejections = [...pendingRejections];
    pendingRejections.clear();
    for (let rejectPending of rejections) {
      rejectPending(error);
    }
  }

  function onError(error: Error) {
    writableErrorEmitted = true;
    reject(error);
  }

  function onClose() {
    reject(new WritableClosedError("Writable closed before stream finished"));
  }

  writable.once("error", onError);
  writable.once("close", onClose);

  return {
    cleanup,
    race<T>(promise: Promise<T>) {
      if (writableError) {
        // A read can synchronously close the writable before race() runs.
        // Still observe its promise so a rejection cannot escape unhandled.
        return Promise.race([promise, Promise.reject(writableError)]);
      }

      // Racing against a single long-lived promise retains the resolved value
      // of every race for as long as that promise stays pending, which leaks
      // memory on long streams (https://github.com/nodejs/node/issues/17469).
      // Give each race its own short-lived promise instead, and forget it as
      // soon as the race settles.
      let rejectPending!: (error: Error) => void;
      let pendingPromise = new Promise<never>((_, reject) => {
        rejectPending = reject;
      });
      pendingPromise.catch(() => {});
      pendingRejections.add(rejectPending);

      return Promise.race([promise, pendingPromise]).finally(() => {
        pendingRejections.delete(rejectPending);
      });
    },
    throwIfClosed() {
      if (writableError) {
        throw writableError;
      }

      if (writable.destroyed || writable.writableEnded) {
        throw new WritableClosedError(
          "Cannot write to a destroyed or ended writable stream",
        );
      }
    },
  };
}

function waitForDrain(
  writable: Writable,
  writableError: WritableErrorMonitor,
): Promise<void> {
  let cleanup = () => {};
  let drainPromise = new Promise<void>((resolve) => {
    function onDrain() {
      cleanup();
      resolve();
    }

    cleanup = function cleanup() {
      writable.off("drain", onDrain);
    };

    writable.once("drain", onDrain);
  });

  return writableError.race(drainPromise).finally(cleanup);
}

export async function writeAsyncIterableToWritable(
  iterable: AsyncIterable<Uint8Array>,
  writable: Writable,
) {
  let writableError = monitorWritableError(writable);
  let iterator = iterable[Symbol.asyncIterator]();
  let completed = false;

  try {
    while (true) {
      writableError.throwIfClosed();

      let { done, value: chunk } = await writableError.race(iterator.next());

      if (done) {
        completed = true;
        break;
      }

      writableError.throwIfClosed();

      let canContinueWriting = writable.write(chunk);

      if (!canContinueWriting) {
        await waitForDrain(writable, writableError);
      }
    }

    writable.end();
  } catch (error: any) {
    if (!completed) {
      try {
        Promise.resolve(iterator.return?.()).catch(() => {});
      } catch {
        // Ignore return errors so we preserve the original write failure.
      }
    }
    destroyWritable(writable, error);
    throw error;
  } finally {
    writableError.cleanup();
  }
}

export async function readableStreamToString(
  stream: ReadableStream<Uint8Array>,
  encoding?: BufferEncoding,
) {
  let reader = stream.getReader();
  let chunks: Uint8Array[] = [];

  try {
    while (true) {
      let { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        chunks.push(value);
      }
    }

    return Buffer.concat(chunks).toString(encoding);
  } finally {
    reader.releaseLock();
  }
}

export const createReadableStreamFromReadable = (
  source: Readable & { readableHighWaterMark?: number },
) => {
  let pump = new StreamPump(source);
  let stream = new ReadableStream(pump, pump);
  return stream;
};

class StreamPump {
  public highWaterMark: number;
  public accumulatedSize: number;
  private stream: Stream & {
    readableHighWaterMark?: number;
    readable?: boolean;
    resume?: () => void;
    pause?: () => void;
    destroy?: (error?: Error) => void;
  };
  private controller?: ReadableStreamController<Uint8Array>;
  private bufferedChunks: Uint8Array<ArrayBuffer>[] = [];
  private bufferedSize = 0;
  private flushScheduled = false;

  constructor(
    stream: Stream & {
      readableHighWaterMark?: number;
      readable?: boolean;
      resume?: () => void;
      pause?: () => void;
      destroy?: (error?: Error) => void;
    },
  ) {
    this.highWaterMark =
      stream.readableHighWaterMark ||
      new Stream.Readable().readableHighWaterMark;
    this.accumulatedSize = 0;
    this.stream = stream;
    this.enqueue = this.enqueue.bind(this);
    this.error = this.error.bind(this);
    this.close = this.close.bind(this);
  }

  size(chunk: Uint8Array) {
    return chunk?.byteLength || 0;
  }

  start(controller: ReadableStreamController<Uint8Array>) {
    this.controller = controller;
    this.stream.on("data", this.enqueue);
    this.stream.once("error", this.error);
    this.stream.once("end", this.close);
    this.stream.once("close", this.close);
  }

  pull() {
    this.resume();
  }

  cancel(reason?: Error) {
    this.bufferedChunks = [];
    this.bufferedSize = 0;

    if (this.stream.destroy) {
      this.stream.destroy(reason);
    }

    this.stream.off("data", this.enqueue);
    this.stream.off("error", this.error);
    this.stream.off("end", this.close);
    this.stream.off("close", this.close);

    // The destroyed stream can still emit an error (e.g. a file that fails to
    // open after the cancel), so keep handling it until the stream closes
    let ignoreError = () => {};
    this.stream.on("error", ignoreError);
    this.stream.once("close", () => this.stream.off("error", ignoreError));
  }

  enqueue(chunk: Uint8Array | string) {
    if (this.controller) {
      try {
        let bytes: Uint8Array<ArrayBuffer> =
          typeof chunk === "string"
            ? Buffer.from(chunk)
            : new Uint8Array(chunk);

        // Some producers (e.g. React DOM's Bun build) emit many tiny chunks
        // synchronously. Coalesce chunks that arrive in the same tick so
        // each one does not pay the full ReadableStream/writable bridge
        // cost. Large chunks, and a buffer that reaches the high water
        // mark, are flushed immediately; anything else is flushed on the
        // next microtask, so streaming output is never held back waiting
        // for more data.
        if (
          this.bufferedChunks.length === 0 &&
          bytes.byteLength >= this.highWaterMark
        ) {
          this.enqueueBytes(bytes);
          return;
        }

        this.bufferedChunks.push(bytes);
        this.bufferedSize += bytes.byteLength;

        if (this.bufferedSize >= this.highWaterMark) {
          this.flushBufferedChunks();
        } else if (!this.flushScheduled) {
          this.flushScheduled = true;
          queueMicrotask(() => {
            this.flushScheduled = false;
            this.flushBufferedChunks();
          });
        }
      } catch {
        this.controller.error(
          new Error(
            "Could not create Buffer, chunk must be of type string or an instance of Buffer, ArrayBuffer, or Array or an Array-like Object",
          ),
        );
        this.cancel();
      }
    }
  }

  private enqueueBytes(bytes: Uint8Array<ArrayBuffer>) {
    if (!this.controller) {
      return;
    }

    let available = (this.controller.desiredSize || 0) - bytes.byteLength;
    this.controller.enqueue(bytes);
    if (available <= 0) {
      this.pause();
    }
  }

  private flushBufferedChunks() {
    if (!this.controller || this.bufferedChunks.length === 0) {
      return;
    }

    let chunks = this.bufferedChunks;
    this.bufferedChunks = [];
    this.bufferedSize = 0;

    this.enqueueBytes(chunks.length === 1 ? chunks[0] : Buffer.concat(chunks));
  }

  pause() {
    if (this.stream.pause) {
      this.stream.pause();
    }
  }

  resume() {
    if (this.stream.readable && this.stream.resume) {
      this.stream.resume();
    }
  }

  close() {
    if (this.controller) {
      this.flushBufferedChunks();
      this.controller.close();
      delete this.controller;
    }
  }

  error(error: Error) {
    this.bufferedChunks = [];
    this.bufferedSize = 0;

    if (this.controller) {
      this.controller.error(error);
      delete this.controller;
    }
  }
}
