/**
 * @react-router/express v8.5.4
 *
 * Copyright (c) Remix Software Inc.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE.md file in the root directory of this source tree.
 *
 * @license MIT
 */
import { createRequestHandler as createRequestHandler$1 } from "react-router";
import { createReadableStreamFromReadable, writeReadableStreamToWritable } from "@react-router/node";
//#region server.ts
/**
* Returns a request handler for Express that serves the response using Remix.
*/
function createRequestHandler({ build, getLoadContext, mode = process.env.NODE_ENV }) {
	let handleRequest = createRequestHandler$1(build, mode);
	return async (req, res, next) => {
		try {
			await sendRemixResponse(res, await handleRequest(createRemixRequest(req, res), await getLoadContext?.(req, res)));
		} catch (error) {
			next(error);
		}
	};
}
function createRemixHeaders(requestHeaders) {
	let headers = new Headers();
	for (let [key, values] of Object.entries(requestHeaders)) if (values) if (Array.isArray(values)) for (let value of values) headers.append(key, value);
	else headers.set(key, values);
	return headers;
}
function createRemixRequest(req, res) {
	let trustProxy = req.app?.get("trust proxy fn");
	let forwardedHost = req.get("X-Forwarded-Host");
	let host = forwardedHost && trustProxy?.(req.socket?.remoteAddress, 0) ? forwardedHost.split(",")[0].trimEnd() : req.get("Host") || "";
	let offset = host.startsWith("[") ? host.indexOf("]") + 1 : 0;
	let portIndex = host.indexOf(":", offset);
	let port = Number.parseInt(portIndex === -1 ? "" : host.slice(portIndex + 1), 10);
	let resolvedHost = `${req.hostname?.split(/[\\/?#@]/)[0] || "localhost"}${port && Number.isSafeInteger(port) ? `:${port}` : ""}`;
	let url = new URL(`${getRequestProtocol(req)}://${resolvedHost}${req.originalUrl}`);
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
	if (protocol === "http" || protocol === "https") return protocol;
	return req.socket?.encrypted ? "https" : "http";
}
async function sendRemixResponse(res, nodeResponse) {
	if (isResponseClosed(res)) {
		await nodeResponse.body?.cancel();
		return;
	}
	res.statusMessage = nodeResponse.statusText;
	res.status(nodeResponse.status);
	for (let [key, value] of nodeResponse.headers.entries()) res.append(key, value);
	if (nodeResponse.headers.get("Content-Type")?.match(/text\/event-stream/i)) res.flushHeaders();
	if (nodeResponse.body) try {
		await writeReadableStreamToWritable(nodeResponse.body, res);
	} catch (error) {
		if (isResponseClosed(res)) return;
		throw error;
	}
	else res.end();
}
function isResponseClosed(res) {
	return res.destroyed || res.writableEnded;
}
//#endregion
export { createRequestHandler };
