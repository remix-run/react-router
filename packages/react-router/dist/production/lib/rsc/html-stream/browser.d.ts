
//#region lib/rsc/html-stream/browser.d.ts
declare global {
  interface Window {
    __FLIGHT_DATA: any[];
  }
}
/**
 * Get the prerendered [RSC](https://react.dev/reference/rsc/server-components)
 * stream for hydration. Usually passed directly to your
 * `react-server-dom-xyz/client`'s `createFromReadableStream`.
 *
 * @example
 * import { createFromReadableStream } from "@vitejs/plugin-rsc/browser";
 * import {
 *   unstable_getRSCStream as getRSCStream,
 *   type unstable_RSCPayload as RSCPayload,
 * } from "react-router/dom";
 *
 * const payload = await createFromReadableStream<RSCPayload>(
 *   getRSCStream(),
 * );
 *
 * @name unstable_getRSCStream
 * @public
 * @category RSC
 * @mode rsc
 * @returns A [`ReadableStream`](https://developer.mozilla.org/en-US/docs/Web/API/ReadableStream)
 * that contains the [RSC](https://react.dev/reference/rsc/server-components)
 * data for hydration.
 */
declare function getRSCStream(): ReadableStream;
//#endregion
export { getRSCStream };