/**
 * @react-router/express v7.18.7
 *
 * Copyright (c) Remix Software Inc.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE.md file in the root directory of this source tree.
 *
 * @license MIT
 */

// server.ts
import { createRequestHandler as createRemixRequestHandler } from "react-router";
import {
  createReadableStreamFromReadable,
  writeReadableStreamToWritable
} from "@react-router/node";
function createRequestHandler({
  build,
  getLoadContext,
  mode = process.env.NODE_ENV
}) {
  let handleRequest = createRemixRequestHandler(build, mode);
  return async (req, res, next) => {
    if (!req.originalUrl.startsWith("/") || // eslint-disable-next-line no-control-regex
    /[\\\x00-\x1f]/.test(req.originalUrl.split("?")[0])) {
      res.status(400).type("text/plain").send("Bad Request");
      return;
    }
    try {
      let request = createRemixRequest(req, res);
      let loadContext = await getLoadContext?.(req, res);
      let response = await handleRequest(request, loadContext);
      await sendRemixResponse(res, response);
    } catch (error) {
      next(error);
    }
  };
}
function createRemixHeaders(requestHeaders) {
  let headers = new Headers();
  for (let [key, values] of Object.entries(requestHeaders)) {
    if (values) {
      if (Array.isArray(values)) {
        for (let value of values) {
          headers.append(key, value);
        }
      } else {
        headers.set(key, values);
      }
    }
  }
  return headers;
}
function createRemixRequest(req, res) {
  let [, hostnamePortStr] = req.app?.enabled("trust proxy") ? req.get("X-Forwarded-Host")?.split(":") ?? [] : [];
  let [, hostPortStr] = req.get("host")?.split(":") ?? [];
  let hostnamePort = Number.parseInt(hostnamePortStr, 10);
  let hostPort = Number.parseInt(hostPortStr, 10);
  let port = Number.isSafeInteger(hostnamePort) ? hostnamePort : Number.isSafeInteger(hostPort) ? hostPort : "";
  let hostname = req.hostname.split(/[\\/?#@]/)[0] || "localhost";
  let resolvedHost = `${hostname}${port ? `:${port}` : ""}`;
  let url = new URL(
    `${getRequestProtocol(req)}://${resolvedHost}${req.originalUrl}`
  );
  let controller = new AbortController();
  let init = {
    method: req.method,
    headers: createRemixHeaders(req.headers),
    signal: controller.signal
  };
  res.on("finish", () => controller = null);
  res.on("close", () => controller?.abort());
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = createReadableStreamFromReadable(req);
    init.duplex = "half";
  }
  return new Request(url.href, init);
}
function getRequestProtocol(req) {
  let protocol = req.protocol.trim().toLowerCase().replace(/:$/, "");
  if (protocol === "http" || protocol === "https") {
    return protocol;
  }
  let socket = req.socket;
  return socket?.encrypted ? "https" : "http";
}
async function sendRemixResponse(res, nodeResponse) {
  if (isResponseClosed(res)) {
    await nodeResponse.body?.cancel();
    return;
  }
  res.statusMessage = nodeResponse.statusText;
  res.status(nodeResponse.status);
  for (let [key, value] of nodeResponse.headers.entries()) {
    res.append(key, value);
  }
  if (nodeResponse.headers.get("Content-Type")?.match(/text\/event-stream/i)) {
    res.flushHeaders();
  }
  if (nodeResponse.body) {
    try {
      await writeReadableStreamToWritable(nodeResponse.body, res);
    } catch (error) {
      if (isResponseClosed(res)) {
        return;
      }
      throw error;
    }
  } else {
    res.end();
  }
}
function isResponseClosed(res) {
  return res.destroyed || res.writableEnded;
}
export {
  createRequestHandler
};
