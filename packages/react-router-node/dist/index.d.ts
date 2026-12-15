import * as http from 'node:http';
import { RequestListener } from 'node:http';
import { ServerBuild, UNSAFE_MiddlewareEnabled, RouterContextProvider, AppLoadContext, SessionData, SessionIdStorageStrategy, SessionStorage } from 'react-router';
import * as http2 from 'node:http2';
import { Readable, Writable } from 'node:stream';

/**
 * Information about the client that sent a request.
 */
interface ClientAddress {
    /**
     * The IP address of the client that sent the request.
     *
     * When `trustProxy` is enabled, this may come from trusted proxy headers.
     *
     * [Node.js Reference](https://nodejs.org/api/net.html#socketremoteaddress)
     */
    address: string;
    /**
     * The family of the client IP address.
     *
     * When `trustProxy` is enabled, this may be inferred from trusted proxy headers.
     *
     * [Node.js Reference](https://nodejs.org/api/net.html#socketremotefamily)
     */
    family: 'IPv4' | 'IPv6';
    /**
     * The remote port of the client that sent the request.
     *
     * When `trustProxy` is enabled, this may come from trusted `Forwarded` headers.
     *
     * [Node.js Reference](https://nodejs.org/api/net.html#socketremoteport)
     */
    port: number;
}
/**
 * A function that handles an error that occurred during request handling. May return a response to
 * send to the client, or `undefined` to allow the server to send a default error response.
 *
 * [MDN `Response` Reference](https://developer.mozilla.org/en-US/docs/Web/API/Response)
 *
 * @param error The error that was thrown
 * @returns A response to send to the client, or `undefined` for the default error response
 */
interface ErrorHandler {
    /**
     * Handles a thrown request-processing error and may return a custom response.
     */
    (error: unknown): void | Response | Promise<void | Response>;
}
/**
 * A function that handles an incoming request and returns a response.
 *
 * [MDN `Request` Reference](https://developer.mozilla.org/en-US/docs/Web/API/Request)
 *
 * [MDN `Response` Reference](https://developer.mozilla.org/en-US/docs/Web/API/Response)
 *
 * @param request The incoming request
 * @param client Information about the client that sent the request
 * @returns A response to send to the client
 */
interface FetchHandler {
    /**
     * Handles an incoming request and returns the response sent to the client.
     */
    (request: Request, client: ClientAddress): Response | Promise<Response>;
}

type MaybePromise<T> = T | Promise<T>;
interface RequestListenerOptions$1 {
    build: ServerBuild | (() => ServerBuild | Promise<ServerBuild>);
    getLoadContext?: (request: Request, client: ClientAddress) => UNSAFE_MiddlewareEnabled extends true ? MaybePromise<RouterContextProvider> : MaybePromise<AppLoadContext>;
    mode?: string;
}
/**
 * Creates a request listener that handles requests using Node's built-in HTTP server.
 *
 * @param options Options for creating a request listener.
 * @returns A request listener that can be used with `http.createServer`.
 */
declare function createRequestListener$1(options: RequestListenerOptions$1): RequestListener;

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

/**
 * Options for creating a Node.js request listener.
 */
interface RequestListenerOptions {
    /**
     * Overrides the host portion of the incoming request URL. By default the request URL host is
     * derived from HTTP/2 `:authority`, falling back to the HTTP `Host` header.
     * The effective host must be a valid hostname or bracketed IPv6 address with an optional port.
     *
     * For example, if you have a `$HOST` environment variable that contains the hostname of your
     * server, you can use it to set the host of all incoming request URLs like so:
     *
     * ```ts
     * createRequestListener(handler, { host: process.env.HOST })
     * ```
     */
    host?: string;
    /**
     * An error handler that determines the response when request construction or handling throws.
     * If no response is returned, literal path backslashes, invalid request authorities, and
     * conflicting HTTP/2 authorities receive a 400 Bad Request response. Other errors receive a
     * 500 Internal Server Error response.
     */
    onError?: ErrorHandler;
    /**
     * Overrides the protocol of the incoming request URL. By default the request URL protocol is
     * derived from the connection protocol. So e.g. when serving over HTTPS (using
     * `https.createServer()`), the request URL will begin with `https:`.
     */
    protocol?: string;
    /**
     * Trusts reverse proxy headers. When enabled, `Forwarded`, `X-Forwarded-Host`, and
     * `X-Forwarded-Proto` can provide the incoming request URL host and protocol when `host` and
     * `protocol` are not set. `Forwarded` and `X-Forwarded-For` can provide the client address for
     * request listeners that read client information. Only enable this when your server is behind a
     * trusted proxy that overwrites these headers.
     */
    trustProxy?: boolean;
}
/**
 * Wraps a fetch handler in a Node.js request listener that can be used with:
 *
 * - [`http.createServer()`](https://nodejs.org/api/http.html#httpcreateserveroptions-requestlistener)
 * - [`https.createServer()`](https://nodejs.org/api/https.html#httpscreateserveroptions-requestlistener)
 * - [`http2.createServer()`](https://nodejs.org/api/http2.html#http2createserveroptions-onrequesthandler)
 * - [`http2.createSecureServer()`](https://nodejs.org/api/http2.html#http2createsecureserveroptions-onrequesthandler)
 *
 * Literal backslashes in the request path, invalid URL hosts, and conflicting HTTP/2 `Host` and
 * `:authority` values are rejected before calling the handler. They produce a 400 response unless
 * `onError` returns a custom response. Backslashes in the query and percent-encoded backslashes
 * remain accepted.
 *
 * Example:
 *
 * ```ts
 * import * as http from 'node:http';
 * import { createRequestListener } from 'remix/node-fetch-server';
 *
 * async function handler(request) {
 *   return new Response('Hello, world!');
 * }
 *
 * let server = http.createServer(
 *   createRequestListener(handler)
 * );
 *
 * server.listen(3000);
 * ```
 *
 * @param handler The fetch handler to use for processing incoming requests
 * @param options Request listener options
 * @returns A Node.js request listener function
 */
declare function createRequestListener(handler: (request: Request) => Response | Promise<Response>, options?: RequestListenerOptions): http.RequestListener;
declare function createRequestListener(handler: FetchHandler, options?: RequestListenerOptions): http.RequestListener;
/**
 * Options for creating a `Request` from a Node.js incoming message.
 */
type RequestOptions = Omit<RequestListenerOptions, 'onError'>;
/**
 * Creates a [`Request`](https://developer.mozilla.org/en-US/docs/Web/API/Request) object from
 *
 * - a [`http.IncomingMessage`](https://nodejs.org/api/http.html#class-httpincomingmessage)/[`http.ServerResponse`](https://nodejs.org/api/http.html#class-httpserverresponse) pair
 * - a [`http2.Http2ServerRequest`](https://nodejs.org/api/http2.html#class-http2http2serverrequest)/[`http2.Http2ServerResponse`](https://nodejs.org/api/http2.html#class-http2http2serverresponse) pair
 *
 * @param req The incoming request object
 * @param res The server response object
 * @param options Options for creating the request
 * @returns A `Request` object
 * @throws If the request path contains a literal backslash, the effective host is invalid, or
 * HTTP/2 `Host` and `:authority` values identify different hosts
 */
declare function createRequest(req: http.IncomingMessage | http2.Http2ServerRequest, res: http.ServerResponse | http2.Http2ServerResponse, options?: RequestOptions): Request;
/**
 * Sends a [`Response`](https://developer.mozilla.org/en-US/docs/Web/API/Response) to the client using a Node.js
 * [`http.ServerResponse`](https://nodejs.org/api/http.html#class-httpserverresponse)/[`http2.Http2ServerResponse`](https://nodejs.org/api/http2.html#class-http2http2serverresponse)
 * object.
 * Connection-specific response headers are omitted when sending over HTTP/2.
 *
 * @param res The server response object
 * @param response The response to send
 */
declare function sendResponse(res: http.ServerResponse | http2.Http2ServerResponse, response: Response): Promise<void>;

interface FileSessionStorageOptions {
    /**
     * The Cookie used to store the session id on the client, or options used
     * to automatically create one.
     */
    cookie?: SessionIdStorageStrategy["cookie"];
    /**
     * The directory to use to store session files.
     */
    dir: string;
}
/**
 * Creates a SessionStorage that stores session data on a filesystem.
 *
 * The advantage of using this instead of cookie session storage is that
 * files may contain much more data than cookies.
 *
 * @see https://api.reactrouter.com/v7/functions/_react-router_node.createFileSessionStorage
 */
declare function createFileSessionStorage<Data = SessionData, FlashData = Data>({ cookie, dir, }: FileSessionStorageOptions): SessionStorage<Data, FlashData>;

declare function writeReadableStreamToWritable(stream: ReadableStream, writable: Writable): Promise<void>;
declare function writeAsyncIterableToWritable(iterable: AsyncIterable<Uint8Array>, writable: Writable): Promise<void>;
declare function readableStreamToString(stream: ReadableStream<Uint8Array>, encoding?: BufferEncoding): Promise<string>;
declare const createReadableStreamFromReadable: (source: Readable & {
    readableHighWaterMark?: number;
}) => ReadableStream<Uint8Array>;

export { type RequestListenerOptions$1 as RequestListenerOptions, createRequestListener as UNSAFE_createFetchRequestListener, createRequest as UNSAFE_createRequest, sendResponse as UNSAFE_sendResponse, createFileSessionStorage, createReadableStreamFromReadable, createRequestListener$1 as createRequestListener, readableStreamToString, writeAsyncIterableToWritable, writeReadableStreamToWritable };
