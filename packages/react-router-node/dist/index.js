/**
 * @react-router/node v7.18.7
 *
 * Copyright (c) Remix Software Inc.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE.md file in the root directory of this source tree.
 *
 * @license MIT
 */
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// index.ts
var index_exports = {};
__export(index_exports, {
  UNSAFE_createFetchRequestListener: () => createRequestListener,
  UNSAFE_createRequest: () => createRequest,
  UNSAFE_sendResponse: () => sendResponse,
  createFileSessionStorage: () => createFileSessionStorage,
  createReadableStreamFromReadable: () => createReadableStreamFromReadable,
  createRequestListener: () => createRequestListener2,
  readableStreamToString: () => readableStreamToString,
  writeAsyncIterableToWritable: () => writeAsyncIterableToWritable,
  writeReadableStreamToWritable: () => writeReadableStreamToWritable
});
module.exports = __toCommonJS(index_exports);

// server.ts
var import_react_router = require("react-router");

// vendor/node-fetch-server/request-listener.ts
var net = __toESM(require("net"));

// vendor/node-fetch-server/request-abort.ts
var requestAbortReasons = /* @__PURE__ */ new WeakSet();
var RequestLifecycle = class {
  #controller = new AbortController();
  #finished = false;
  #closed = false;
  responseReader;
  get signal() {
    return this.#controller.signal;
  }
  get closed() {
    return this.#closed;
  }
  abort(reason) {
    if (!this.#finished) this.#controller.abort(reason);
  }
  close() {
    if (this.#closed) return;
    this.#closed = true;
    if (!this.#finished) this.#controller.abort();
    if (this.responseReader !== void 0) {
      void this.responseReader.cancel().catch(() => void 0);
    }
  }
  finish() {
    this.#finished = true;
  }
};
function observeResponseForRequestLifecycle(res, lifecycle) {
  res.on("close", () => lifecycle.close());
  res.on("finish", () => lifecycle.finish());
}
function isRequestAlreadyAborted(req) {
  if ("aborted" in req && req.aborted === true) return true;
  if ("readableAborted" in req && req.readableAborted === true) return true;
  return req.destroyed && !isRequestComplete(req);
}
function isRequestComplete(req) {
  if ("complete" in req && req.complete === true) return true;
  return req.readableEnded;
}
function createRequestAbortError() {
  let error = new DOMException("The request was aborted.", "AbortError");
  markRequestAbortReason(error);
  return error;
}
function markRequestAbortReason(error) {
  if (error != null && (typeof error === "object" || typeof error === "function")) {
    requestAbortReasons.add(error);
  }
}
function isRequestAbortReason(error) {
  return error != null && (typeof error === "object" || typeof error === "function") && requestAbortReasons.has(error);
}

// vendor/node-fetch-server/request-listener.ts
var http2ConnectionSpecificHeaders = [
  "connection",
  "http2-settings",
  "keep-alive",
  "proxy-connection",
  "te",
  "transfer-encoding",
  "upgrade"
];
function createRequestListener(handler, options) {
  let onError = options?.onError ?? defaultErrorHandler;
  let expectsClient = handler.length >= 2;
  return (req, res) => {
    let lifecycle = new RequestLifecycle();
    observeResponseForRequestLifecycle(res, lifecycle);
    let request;
    try {
      request = createRequestWithLifecycle(req, options, lifecycle);
    } catch (error) {
      return sendErrorResponse(res, onError, error, lifecycle);
    }
    let response;
    try {
      response = expectsClient ? handler(request, createClientAddress(req, options)) : handler(request);
    } catch (error) {
      if (isRequestAbortError(request, error)) return Promise.resolve();
      return sendErrorResponse(res, onError, error, lifecycle, request);
    }
    if (isPromiseLike(response)) {
      return response.then(
        (response2) => sendResponseForRequest(res, response2, request, onError, lifecycle),
        (error) => {
          if (isRequestAbortError(request, error)) return;
          return sendErrorResponse(res, onError, error, lifecycle, request);
        }
      );
    }
    return sendResponseForRequest(res, response, request, onError, lifecycle);
  };
}
function isResponseClosed(res, lifecycle) {
  return lifecycle.closed || res.destroyed;
}
async function sendErrorResponse(res, onError, error, lifecycle, request) {
  let response = await createErrorResponse(onError, error);
  if (isResponseClosed(res, lifecycle) || request?.signal.aborted || hasResponseStarted(res)) return;
  try {
    await writeResponse(res, response, lifecycle);
  } catch (error2) {
    if (isResponseClosed(res, lifecycle) || request && isRequestAbortError(request, error2)) return;
    res.destroy();
    console.error("Failed to write the error response", error2);
  }
}
function sendResponseForRequest(res, response, request, onError, lifecycle) {
  if (isResponseClosed(res, lifecycle) || request.signal.aborted) return;
  let contentLength;
  try {
    contentLength = writeResponseHead(res, response);
    if (response.body == null || res.req.method === "HEAD") {
      res.end();
      return;
    }
  } catch (error) {
    return handleResponseSendError(res, request, onError, error, lifecycle);
  }
  return writeResponseBody(res, response.body, lifecycle, contentLength).then(
    void 0,
    (error) => handleResponseSendError(res, request, onError, error, lifecycle)
  );
}
async function handleResponseSendError(res, request, onError, error, lifecycle) {
  if (isResponseClosed(res, lifecycle)) return;
  if (isRequestAbortError(request, error)) return;
  if (hasResponseStarted(res)) {
    destroyResponse(res, error);
    void createErrorResponse(onError, error);
    return;
  }
  await sendErrorResponse(res, onError, error, lifecycle, request);
}
async function createErrorResponse(onError, error) {
  try {
    let response = await onError(error);
    if (response != null) return response;
    return error instanceof RequestAuthorityError || error instanceof RequestTargetError ? new Response("Bad Request", { status: 400 }) : internalServerError();
  } catch (error2) {
    console.error(`There was an error in the error handler: ${error2}`);
    return internalServerError();
  }
}
function defaultErrorHandler(error) {
  console.error(error);
}
function internalServerError() {
  return new Response("Internal Server Error", {
    status: 500,
    headers: {
      "Content-Type": "text/plain"
    }
  });
}
function isPromiseLike(value) {
  return typeof value.then === "function";
}
function isRequestAbortError(request, error) {
  return isRequestAbortReason(error) || request.signal.aborted && error === request.signal.reason;
}
function hasResponseStarted(res) {
  return res.headersSent;
}
function destroyResponse(res, error) {
  if (res.destroyed) return;
  if (error instanceof Error) {
    res.destroy(error);
  } else {
    res.destroy();
  }
}
var RequestBodySource = class {
  #req;
  #lifecycle;
  #controller;
  #requestEnded = false;
  #bodyClosed = false;
  constructor(req, lifecycle) {
    this.#req = req;
    this.#lifecycle = lifecycle;
  }
  start(controller) {
    this.#controller = controller;
    this.#req.on("error", this.#onError);
    if (isRequestAlreadyAborted(this.#req)) {
      this.#abort(createRequestAbortError(), true);
      return;
    }
    this.#req.on("data", this.#onData);
    this.#req.on("end", this.#onEnd);
    this.#req.on("aborted", this.#onAborted);
    this.#req.on("close", this.#onClose);
    if (isRequestAlreadyAborted(this.#req)) {
      this.#abort(createRequestAbortError(), true);
    }
  }
  pull() {
    this.#req.resume();
  }
  cancel() {
    if (this.#bodyClosed) return;
    this.#bodyClosed = true;
    this.#cleanup(false);
  }
  #cleanup(keepErrorListener) {
    this.#req.removeListener("data", this.#onData);
    this.#req.removeListener("end", this.#onEnd);
    if (!keepErrorListener) this.#req.removeListener("error", this.#onError);
    this.#req.removeListener("aborted", this.#onAborted);
    this.#req.removeListener("close", this.#onClose);
  }
  #close() {
    if (this.#bodyClosed) return;
    this.#bodyClosed = true;
    this.#cleanup(false);
    this.#controller?.close();
  }
  #abort(error, keepErrorListener) {
    if (this.#bodyClosed) return;
    this.#bodyClosed = true;
    this.#cleanup(keepErrorListener);
    this.#lifecycle.abort(error);
    this.#controller?.error(error);
  }
  #onData = (chunk) => {
    if (this.#controller == null) return;
    this.#controller.enqueue(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    if (this.#controller.desiredSize != null && this.#controller.desiredSize <= 0) {
      this.#req.pause();
    }
  };
  #onEnd = () => {
    this.#requestEnded = true;
    this.#close();
  };
  #onError = (error) => {
    markRequestAbortReason(error);
    this.#abort(error, false);
  };
  #onAborted = () => {
    this.#abort(createRequestAbortError(), true);
  };
  #onClose = () => {
    if (!this.#requestEnded) this.#abort(createRequestAbortError(), true);
  };
};
function hasRequestBody(req, method) {
  if (method === "GET" || method === "HEAD") return false;
  if (req.httpVersionMajor === 1 && req.headers["transfer-encoding"] === void 0) {
    let contentLength = req.headers["content-length"];
    if (contentLength === void 0 || contentLength === "0") {
      return false;
    }
  }
  return true;
}
function createRequest(req, res, options) {
  let lifecycle = new RequestLifecycle();
  let request = createRequestWithLifecycle(req, options, lifecycle);
  observeResponseForRequestLifecycle(res, lifecycle);
  return request;
}
function createRequestWithLifecycle(req, options, lifecycle) {
  validateRequestTarget(req);
  let method = req.method ?? "GET";
  let protocol = getRequestProtocol(req, options);
  let host = getRequestHost(req, options);
  let target = req.url;
  let absoluteTarget = target === void 0 ? null : /^https?:\/\/([^/?#]*)(.*)$/i.exec(target);
  if (absoluteTarget !== null) {
    let targetHost = absoluteTarget[1];
    validateRequestAuthority(targetHost);
    host = options?.host ?? (options?.trustProxy ? getForwardedHost(req.headers) : void 0) ?? targetHost;
    target = absoluteTarget[2].startsWith("/") ? absoluteTarget[2] : `/${absoluteTarget[2]}`;
  } else if (target === "*") {
    target = "/*";
  } else if (target !== void 0 && !target.startsWith("/")) {
    throw new RequestTargetError("Invalid request target");
  }
  let url = `${protocol}//${host}${target}`;
  let init = {
    method,
    headers: createHeadersInit(req),
    signal: lifecycle.signal
  };
  if (hasRequestBody(req, method)) {
    init.body = new ReadableStream(new RequestBodySource(req, lifecycle));
    init.duplex = "half";
  }
  return new Request(url, init);
}
var RequestTargetError = class extends Error {
};
function validateRequestTarget(req) {
  let url = req.url;
  if (url === void 0) return;
  if (/[\x00-\x1f]/.test(url.split("?", 1)[0])) {
    throw new RequestTargetError("Invalid request target: control character in path");
  }
  let backslashIndex = url.indexOf("\\");
  if (backslashIndex === -1) return;
  let queryIndex = url.indexOf("?");
  if (queryIndex === -1 || backslashIndex < queryIndex) {
    throw new RequestTargetError("Invalid request target: backslash in path");
  }
}
function getRequestProtocol(req, options) {
  return options?.protocol ?? (options?.trustProxy ? getForwardedProtocol(req.headers) : void 0) ?? ("encrypted" in req.socket && req.socket.encrypted ? "https:" : "http:");
}
function createClientAddress(req, options) {
  let forwardedClient = options?.trustProxy ? getForwardedClientAddress(req.headers) : void 0;
  return {
    address: forwardedClient?.address ?? req.socket.remoteAddress ?? "",
    family: forwardedClient?.family ?? req.socket.remoteFamily,
    port: forwardedClient?.port ?? req.socket.remotePort
  };
}
function getRequestHost(req, options) {
  let authority = getRequestAuthority(req);
  let host = options?.host ?? (options?.trustProxy ? getForwardedHost(req.headers) : void 0) ?? authority ?? getHeaderValue(req.headers, "host") ?? "localhost";
  validateRequestAuthority(host);
  return host;
}
var RequestAuthorityError = class extends Error {
};
var lastValidAuthority;
function validateRequestAuthority(authority) {
  if (authority === lastValidAuthority) return;
  if (isValidSimpleAuthority(authority)) {
    lastValidAuthority = authority;
    return;
  }
  parseRequestAuthority(authority);
}
function isValidSimpleAuthority(authority) {
  let len = authority.length;
  if (len === 0 || len > 259) return false;
  let hostEnd = len;
  let colonIndex = authority.lastIndexOf(":");
  if (colonIndex !== -1) {
    if (authority.indexOf(":") !== colonIndex || colonIndex === 0 || colonIndex === len - 1) {
      return false;
    }
    let port = 0;
    for (let i = colonIndex + 1; i < len; i++) {
      let digit = authority.charCodeAt(i) - 48;
      if (digit < 0 || digit > 9) return false;
      port = port * 10 + digit;
    }
    if (port > 65535) return false;
    hostEnd = colonIndex;
  }
  let labelStart = 0;
  let hasAlpha = false;
  let lastLabelHasAlphaOrHyphen = false;
  let dotCount = 0;
  for (let i = 0; i < hostEnd; i++) {
    let code = authority.charCodeAt(i);
    if (code === 46) {
      if (i === labelStart) return false;
      dotCount++;
      labelStart = i + 1;
      lastLabelHasAlphaOrHyphen = false;
    } else if (code >= 97 && code <= 122 || code >= 65 && code <= 90) {
      hasAlpha = true;
      lastLabelHasAlphaOrHyphen = true;
    } else if (code >= 48 && code <= 57) {
    } else if (code === 45) {
      if (i === labelStart || i + 1 === hostEnd || authority.charCodeAt(i + 1) === 46) {
        return false;
      }
      if (i - labelStart === 2 && authority.charCodeAt(i + 1) === 45) {
        return false;
      }
      lastLabelHasAlphaOrHyphen = true;
    } else {
      return false;
    }
  }
  if (labelStart === hostEnd) return false;
  if (hasAlpha) {
    if (!lastLabelHasAlphaOrHyphen) return false;
    if (authority.charCodeAt(labelStart) === 48 && labelStart + 1 < hostEnd) {
      let second = authority.charCodeAt(labelStart + 1);
      if (second === 120 || second === 88) return false;
    }
    return true;
  }
  if (dotCount !== 3) return false;
  let octet = 0;
  let octetLen = 0;
  for (let i = 0; i <= hostEnd; i++) {
    if (i === hostEnd || authority.charCodeAt(i) === 46) {
      if (octetLen === 0 || octet > 255) return false;
      octet = 0;
      octetLen = 0;
    } else {
      let digit = authority.charCodeAt(i) - 48;
      if (digit < 0 || digit > 9) return false;
      if (octetLen === 1 && octet === 0) return false;
      octet = octet * 10 + digit;
      octetLen++;
    }
  }
  return true;
}
function parseRequestAuthority(authority, protocol = "http:") {
  if (/[/\\?#@\s\p{Cc}]/u.test(authority)) {
    throw new RequestAuthorityError("Invalid request authority");
  }
  let url;
  try {
    url = new URL(`${protocol}//${authority}`);
  } catch {
    url = null;
  }
  if (url == null || url.hostname === "") {
    throw new RequestAuthorityError("Invalid request authority");
  }
  return url;
}
function getRequestAuthority(req) {
  let value = req.headers[":authority"];
  let authority = Array.isArray(value) ? value[0] : value;
  let host = req.headers.host;
  if (authority != null && host != null) {
    let scheme = req.headers[":scheme"];
    let protocol = (Array.isArray(scheme) ? scheme[0] : scheme) ?? ("encrypted" in req.socket && req.socket.encrypted ? "https" : "http");
    let authorityUrl = parseRequestAuthority(authority, `${protocol}:`);
    let hostUrl = parseRequestAuthority(host, `${protocol}:`);
    if (authorityUrl.host !== hostUrl.host) {
      throw new RequestAuthorityError("Host header does not match :authority");
    }
  }
  return authority;
}
function getHeaderValue(headers, name) {
  let value = headers[name];
  if (value == null) return void 0;
  return Array.isArray(value) ? value.join(", ") : value;
}
function getForwardedProtocol(headers) {
  return normalizeForwardedProtocol(
    getForwardedHeaderParameter(getHeaderValue(headers, "forwarded"), "proto")
  ) ?? getXForwardedProtoHeaderProtocol(getHeaderValue(headers, "x-forwarded-proto"));
}
function getForwardedHost(headers) {
  return normalizeForwardedHost(
    getForwardedHeaderParameter(getHeaderValue(headers, "forwarded"), "host")
  ) ?? normalizeForwardedHost(getFirstHeaderValue(getHeaderValue(headers, "x-forwarded-host")));
}
function getForwardedClientAddress(headers) {
  return normalizeForwardedClientAddress(
    getForwardedHeaderParameter(getHeaderValue(headers, "forwarded"), "for")
  ) ?? normalizeForwardedClientAddress(getFirstHeaderValue(getHeaderValue(headers, "x-forwarded-for")));
}
function getForwardedHeaderParameter(value, parameterName) {
  if (value == null) return void 0;
  for (let element of splitHeaderValue(value, ",")) {
    for (let parameter of splitHeaderValue(element, ";")) {
      let index = parameter.indexOf("=");
      if (index === -1) continue;
      let name = parameter.slice(0, index).trim().toLowerCase();
      if (name !== parameterName) continue;
      return unquoteHeaderValue(parameter.slice(index + 1).trim());
    }
  }
  return void 0;
}
function getXForwardedProtoHeaderProtocol(value) {
  return normalizeForwardedProtocol(getFirstHeaderValue(value));
}
function getFirstHeaderValue(value) {
  if (value == null) return void 0;
  let firstValue = splitHeaderValue(value, ",")[0];
  return firstValue == null ? void 0 : unquoteHeaderValue(firstValue.trim());
}
function normalizeForwardedProtocol(value) {
  if (value == null) return void 0;
  let protocol = value.trim().toLowerCase();
  if (protocol.endsWith(":")) protocol = protocol.slice(0, -1);
  return protocol === "http" || protocol === "https" ? `${protocol}:` : void 0;
}
function normalizeForwardedHost(value) {
  if (value == null) return void 0;
  let host = value.trim();
  return host === "" ? void 0 : host;
}
function normalizeForwardedClientAddress(value) {
  if (value == null) return void 0;
  let input = value.trim();
  if (input === "" || input.toLowerCase() === "unknown" || input.startsWith("_")) {
    return void 0;
  }
  let address = input;
  let port;
  if (address.startsWith("[")) {
    let end = address.indexOf("]");
    if (end === -1) return void 0;
    let portInput = address.slice(end + 1);
    address = address.slice(1, end);
    port = parseForwardedPort(portInput);
  } else {
    let colonIndex = address.lastIndexOf(":");
    if (colonIndex !== -1 && address.indexOf(":") === colonIndex) {
      port = parseForwardedPort(address.slice(colonIndex));
      if (port !== void 0) address = address.slice(0, colonIndex);
    }
  }
  let version = net.isIP(address);
  if (version === 4) return { address, family: "IPv4", port };
  if (version === 6) return { address, family: "IPv6", port };
  return void 0;
}
function parseForwardedPort(value) {
  if (!value.startsWith(":")) return void 0;
  let port = Number(value.slice(1));
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : void 0;
}
function splitHeaderValue(value, delimiter) {
  let parts = [];
  let start = 0;
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < value.length; index++) {
    let char = value[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quoted && char === "\\") {
      escaped = true;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && char === delimiter) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}
function unquoteHeaderValue(value) {
  if (!value.startsWith('"') || !value.endsWith('"')) return value;
  let unquoted = "";
  for (let index = 1; index < value.length - 1; index++) {
    let char = value[index];
    if (char === "\\" && index + 1 < value.length - 1) {
      index++;
      unquoted += value[index];
    } else {
      unquoted += char;
    }
  }
  return unquoted;
}
function createHeadersInit(req) {
  let raw = req.headers;
  if (req.httpVersionMajor === 1) {
    let canReuse = true;
    for (let key in raw) {
      if (!Object.hasOwn(raw, key)) continue;
      if (typeof raw[key] !== "string" || key.charCodeAt(0) === 58) {
        canReuse = false;
        break;
      }
    }
    if (canReuse) return raw;
  }
  let headers = /* @__PURE__ */ Object.create(null);
  for (let key in raw) {
    if (!Object.hasOwn(raw, key) || key.charCodeAt(0) === 58) continue;
    let value = raw[key];
    if (value == null) continue;
    headers[key] = Array.isArray(value) ? value.join(", ") : value;
  }
  return headers;
}
async function sendResponse(res, response) {
  await writeResponse(res, response);
}
async function writeResponse(res, response, lifecycle) {
  let contentLength = writeResponseHead(res, response);
  if (response.body != null && res.req.method !== "HEAD") {
    await writeResponseBody(res, response.body, lifecycle, contentLength);
  } else {
    res.end();
  }
}
function parseContentLength(value) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return void 0;
  let parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : void 0;
}
function writeResponseHead(res, response) {
  let headers = {};
  for (let [key, value] of response.headers) {
    if (Object.hasOwn(headers, key)) {
      let existing = headers[key];
      if (Array.isArray(existing)) {
        existing.push(value);
      } else {
        headers[key] = [existing, value];
      }
    } else {
      headers[key] = value;
    }
  }
  if (res.req.httpVersionMajor === 1) {
    if (response.statusText) {
      ;
      res.writeHead(response.status, response.statusText, headers);
    } else {
      ;
      res.writeHead(response.status, headers);
    }
  } else {
    removeConnectionSpecificHeaders(headers.connection, (name) => {
      delete headers[name];
    });
    removeConnectionSpecificHeaders(res.getHeader("connection"), (name) => res.removeHeader(name));
    res.writeHead(response.status, headers);
  }
  return parseContentLength(headers["content-length"]);
}
function removeConnectionSpecificHeaders(connection, removeHeader) {
  if (Array.isArray(connection)) connection = connection.join(",");
  if (typeof connection === "string") {
    for (let name of connection.split(",")) {
      let headerName = name.trim().toLowerCase();
      if (headerName !== "") removeHeader(headerName);
    }
  }
  for (let name of http2ConnectionSpecificHeaders) {
    removeHeader(name);
  }
}
async function writeResponseBody(res, body, lifecycle, contentLength) {
  let reader = body.getReader();
  let responseClosed = lifecycle?.closed ?? false;
  let cancelBody;
  if (lifecycle !== void 0) {
    if (lifecycle.closed) {
      void reader.cancel().catch(() => void 0);
      return;
    }
    lifecycle.responseReader = reader;
  } else {
    cancelBody = () => {
      responseClosed = true;
      void reader.cancel().catch(() => void 0);
    };
    res.once("close", cancelBody);
  }
  try {
    if (lifecycle?.closed ?? responseClosed) return;
    let result = await reader.read();
    if (result.done) {
      if (!(lifecycle?.closed ?? responseClosed)) res.end();
      return;
    }
    if (contentLength !== void 0 && result.value.byteLength === contentLength) {
      if (!(lifecycle?.closed ?? responseClosed)) res.end(result.value);
      void reader.cancel().catch(() => void 0);
      return;
    }
    while (!(lifecycle?.closed ?? responseClosed)) {
      if (res.write(result.value) === false) {
        await waitForDrainOrClose(res);
        if ((lifecycle?.closed ?? responseClosed) || res.destroyed) {
          void reader.cancel().catch(() => void 0);
          return;
        }
      }
      result = await reader.read();
      if (result.done) break;
    }
  } finally {
    if (lifecycle !== void 0) {
      lifecycle.responseReader = void 0;
    } else if (cancelBody !== void 0) {
      res.removeListener("close", cancelBody);
    }
  }
  if (lifecycle?.closed ?? responseClosed) return;
  res.end();
}
async function waitForDrainOrClose(res) {
  if (res.destroyed) return;
  await new Promise((resolve) => {
    function cleanup() {
      res.removeListener("close", onClose);
      res.removeListener("drain", onDrain);
    }
    function onClose() {
      cleanup();
      resolve();
    }
    function onDrain() {
      cleanup();
      resolve();
    }
    res.once("close", onClose);
    res.once("drain", onDrain);
  });
}

// server.ts
function createRequestListener2(options) {
  let handleRequest = (0, import_react_router.createRequestHandler)(options.build, options.mode);
  return createRequestListener(
    async (request, client) => {
      let loadContext = await options.getLoadContext?.(request, client);
      return handleRequest(request, loadContext);
    }
  );
}

// sessions/fileStorage.ts
var import_node_fs = require("fs");
var path = __toESM(require("path"));
var import_react_router2 = require("react-router");
function createFileSessionStorage({
  cookie,
  dir
}) {
  return (0, import_react_router2.createSessionStorage)({
    cookie,
    async createData(data, expires) {
      let content = JSON.stringify({ data, expires });
      while (true) {
        let randomBytes = crypto.getRandomValues(new Uint8Array(8));
        let id = Buffer.from(randomBytes).toString("hex");
        try {
          let file = getFile(dir, id);
          if (!file) {
            throw new Error("Error generating session");
          }
          await import_node_fs.promises.mkdir(path.dirname(file), { recursive: true });
          await import_node_fs.promises.writeFile(file, content, { encoding: "utf-8", flag: "wx" });
          return id;
        } catch (error) {
          if (error.code !== "EEXIST") throw error;
        }
      }
    },
    async readData(id) {
      try {
        let file = getFile(dir, id);
        if (!file) {
          return null;
        }
        let content = JSON.parse(await import_node_fs.promises.readFile(file, "utf-8"));
        let data = content.data;
        let expires = typeof content.expires === "string" ? new Date(content.expires) : null;
        if (!expires || expires > /* @__PURE__ */ new Date()) {
          return data;
        }
        if (expires) await import_node_fs.promises.unlink(file);
        return null;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return null;
      }
    },
    async updateData(id, data, expires) {
      let content = JSON.stringify({ data, expires });
      let file = getFile(dir, id);
      if (!file) {
        return;
      }
      await import_node_fs.promises.mkdir(path.dirname(file), { recursive: true });
      await import_node_fs.promises.writeFile(file, content, "utf-8");
    },
    async deleteData(id) {
      if (!id) {
        return;
      }
      let file = getFile(dir, id);
      if (!file) {
        return;
      }
      try {
        await import_node_fs.promises.unlink(file);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
  });
}
function getFile(dir, id) {
  if (!/^[0-9a-f]{16}$/i.test(id)) {
    return null;
  }
  return path.join(dir, id.slice(0, 4), id.slice(4));
}

// stream.ts
var import_node_stream = require("stream");
async function writeReadableStreamToWritable(stream, writable) {
  let reader = stream.getReader();
  let flushable = writable;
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
  } catch (error) {
    try {
      reader.cancel(error instanceof WritableClosedError ? void 0 : error).catch(() => {
      });
    } catch {
    }
    destroyWritable(writable, error);
    throw error;
  } finally {
    writableError.cleanup();
    try {
      reader.releaseLock();
    } catch {
    }
  }
}
var WritableClosedError = class extends Error {
};
function destroyWritable(writable, error) {
  if (error instanceof WritableClosedError || writable.destroyed) {
    return;
  }
  writable.once("error", () => {
  });
  writable.destroy(error);
}
function monitorWritableError(writable) {
  let writableStartedDestroyed = writable.destroyed;
  let settled = false;
  let writableErrorEmitted = false;
  let writableError;
  let rejectWritableError;
  let writableErrorPromise = new Promise((_, reject2) => {
    rejectWritableError = reject2;
  });
  writableErrorPromise.catch(() => {
  });
  function cleanup() {
    if (!writableStartedDestroyed && writable.destroyed && writable.errored && !writableErrorEmitted) {
      return;
    }
    writable.off("error", onError);
    writable.off("close", onClose);
  }
  function reject(error) {
    if (settled) {
      return;
    }
    settled = true;
    writableError = error;
    cleanup();
    rejectWritableError(error);
  }
  function onError(error) {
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
    race(promise) {
      return Promise.race([promise, writableErrorPromise]);
    },
    throwIfClosed() {
      if (writableError) {
        throw writableError;
      }
      if (writable.destroyed || writable.writableEnded) {
        throw new WritableClosedError(
          "Cannot write to a destroyed or ended writable stream"
        );
      }
    }
  };
}
function waitForDrain(writable, writableError) {
  let cleanup = () => {
  };
  let drainPromise = new Promise((resolve) => {
    function onDrain() {
      cleanup();
      resolve();
    }
    cleanup = function cleanup2() {
      writable.off("drain", onDrain);
    };
    writable.once("drain", onDrain);
  });
  return writableError.race(drainPromise).finally(cleanup);
}
async function writeAsyncIterableToWritable(iterable, writable) {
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
  } catch (error) {
    if (!completed) {
      try {
        Promise.resolve(iterator.return?.()).catch(() => {
        });
      } catch {
      }
    }
    destroyWritable(writable, error);
    throw error;
  } finally {
    writableError.cleanup();
  }
}
async function readableStreamToString(stream, encoding) {
  let reader = stream.getReader();
  let chunks = [];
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
}
var createReadableStreamFromReadable = (source) => {
  let pump = new StreamPump(source);
  let stream = new ReadableStream(pump, pump);
  return stream;
};
var StreamPump = class {
  highWaterMark;
  accumulatedSize;
  stream;
  controller;
  constructor(stream) {
    this.highWaterMark = stream.readableHighWaterMark || new import_node_stream.Stream.Readable().readableHighWaterMark;
    this.accumulatedSize = 0;
    this.stream = stream;
    this.enqueue = this.enqueue.bind(this);
    this.error = this.error.bind(this);
    this.close = this.close.bind(this);
  }
  size(chunk) {
    return chunk?.byteLength || 0;
  }
  start(controller) {
    this.controller = controller;
    this.stream.on("data", this.enqueue);
    this.stream.once("error", this.error);
    this.stream.once("end", this.close);
    this.stream.once("close", this.close);
  }
  pull() {
    this.resume();
  }
  cancel(reason) {
    if (this.stream.destroy) {
      this.stream.destroy(reason);
    }
    this.stream.off("data", this.enqueue);
    this.stream.off("error", this.error);
    this.stream.off("end", this.close);
    this.stream.off("close", this.close);
    let ignoreError = () => {
    };
    this.stream.on("error", ignoreError);
    this.stream.once("close", () => this.stream.off("error", ignoreError));
  }
  enqueue(chunk) {
    if (this.controller) {
      try {
        let bytes = chunk instanceof Uint8Array ? chunk : Buffer.from(chunk);
        let available = (this.controller.desiredSize || 0) - bytes.byteLength;
        this.controller.enqueue(bytes);
        if (available <= 0) {
          this.pause();
        }
      } catch (e) {
        this.controller.error(
          new Error(
            "Could not create Buffer, chunk must be of type string or an instance of Buffer, ArrayBuffer, or Array or an Array-like Object"
          )
        );
        this.cancel();
      }
    }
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
      this.controller.close();
      delete this.controller;
    }
  }
  error(error) {
    if (this.controller) {
      this.controller.error(error);
      delete this.controller;
    }
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  UNSAFE_createFetchRequestListener,
  UNSAFE_createRequest,
  UNSAFE_sendResponse,
  createFileSessionStorage,
  createReadableStreamFromReadable,
  createRequestListener,
  readableStreamToString,
  writeAsyncIterableToWritable,
  writeReadableStreamToWritable
});
/*!
 * Vendored from @remix-run/node-fetch-server@1.1.0
 * https://github.com/remix-run/remix/blob/83d5fe3c41f04542ee57355752a946b782e59c73/packages/node-fetch-server/src/lib/request-listener.ts
 *
 * Local changes are marked with `[react-router]` comments. Keep this file as
 * close to upstream as possible so later upstream changes can be ported by diff.
 *
 * MIT License
 *
 * Copyright (c) 2025 Shopify Inc.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
