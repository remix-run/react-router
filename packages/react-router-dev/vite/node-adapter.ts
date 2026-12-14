import type { ServerResponse } from "node:http";

import type * as Vite from "vite";
import { UNSAFE_createRequest as createRequest } from "@react-router/node";
import invariant from "../invariant";

export { UNSAFE_sendResponse as sendResponse } from "@react-router/node";

export type NodeRequestHandler = (
  req: Vite.Connect.IncomingMessage,
  res: ServerResponse,
) => Promise<void>;

// URL parsing treats a literal backslash in the path as a forward slash and
// removes some control characters, so reject them rather than route on a path
// that differs from the one received.
// Returns `true` if the request was rejected and a response has been sent.
// Only needed where the `Request` is not created by `fromNodeRequest`.
export function rejectInvalidRequestPath(
  nodeReq: Vite.Connect.IncomingMessage,
  nodeRes: ServerResponse,
): boolean {
  let url = nodeReq.originalUrl ?? nodeReq.url;
  // eslint-disable-next-line no-control-regex
  if (!url || !/[\\\x00-\x1f]/.test(url.split("?")[0])) {
    return false;
  }
  nodeRes.writeHead(400, { "Content-Type": "text/plain" });
  nodeRes.end("Bad Request");
  return true;
}

// Returns `null` if a `Request` could not be created from the incoming request,
// in which case a `400 Bad Request` response has been sent.
export function fromNodeRequest(
  nodeReq: Vite.Connect.IncomingMessage,
  nodeRes: ServerResponse<Vite.Connect.IncomingMessage>,
): Request | null {
  // Use `req.originalUrl` so React Router is aware of the full path
  invariant(
    nodeReq.originalUrl,
    "Expected `nodeReq.originalUrl` to be defined",
  );
  nodeReq.url = nodeReq.originalUrl;

  try {
    return createRequest(nodeReq, nodeRes);
  } catch (error) {
    console.error(error);
    nodeRes.writeHead(400, { "Content-Type": "text/plain" });
    nodeRes.end("Bad Request");
    return null;
  }
}
