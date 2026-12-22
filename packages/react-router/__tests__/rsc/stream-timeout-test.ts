/**
 * @jest-environment node
 */
import {
  matchRSCServerRequest,
  type RSCRouteConfigEntry,
} from "../../lib/rsc/server.rsc";

let routes: RSCRouteConfigEntry[] = [
  { id: "root", path: "/", Component: () => null },
];

type RenderOptions = {
  onError(error: unknown): string | undefined;
  signal: AbortSignal;
  temporaryReferences: unknown;
};

async function handle({
  request = new Request("https://remix.run/"),
  streamTimeout,
}: {
  request?: Request;
  streamTimeout?: number;
} = {}) {
  let onError = jest.fn();
  let options: RenderOptions | undefined;
  let response = await matchRSCServerRequest({
    createTemporaryReferenceSet: () => ({}),
    onError,
    request,
    routes,
    streamTimeout,
    generateResponse(match, opts) {
      options = opts;
      return new Response("Encoded Flight", {
        status: match.statusCode,
        headers: match.headers,
      });
    },
  });
  return { onError, options: options!, response };
}

describe("matchRSCServerRequest streamTimeout", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("aborts the render signal after 4950ms by default", async () => {
    let { onError, options } = await handle();
    jest.advanceTimersByTime(4949);
    expect(options.signal.aborted).toBe(false);
    jest.advanceTimersByTime(1);
    expect(options.signal.aborted).toBe(true);
    expect(options.signal.reason).toEqual(new Error("Server Timeout"));

    // React reports the abort reason, which isn't an error in the app
    expect(options.onError(options.signal.reason)).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();
  });

  test("aborts the render signal after a custom streamTimeout", async () => {
    let { options } = await handle({ streamTimeout: 100 });
    jest.advanceTimersByTime(99);
    expect(options.signal.aborted).toBe(false);
    jest.advanceTimersByTime(1);
    expect(options.signal.aborted).toBe(true);
  });

  test("aborts the render signal when the request aborts", async () => {
    let controller = new AbortController();
    let { options } = await handle({
      request: new Request("https://remix.run/", { signal: controller.signal }),
    });
    expect(options.signal.aborted).toBe(false);
    controller.abort();
    expect(options.signal.aborted).toBe(true);
    expect(options.signal.reason).toBe(controller.signal.reason);
  });

  test("clears the timeout once the response body is read", async () => {
    let { options, response } = await handle({ streamTimeout: 100 });
    expect(await response.text()).toBe("Encoded Flight");
    jest.advanceTimersByTime(100);
    expect(options.signal.aborted).toBe(false);
  });
});
