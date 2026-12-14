/*
 * Vendored from @remix-run/node-fetch-server@1.1.0
 * https://github.com/remix-run/remix/blob/83d5fe3c41f04542ee57355752a946b782e59c73/packages/node-fetch-server/src/lib/fetch-handler.ts
 *
 * MIT License, Copyright (c) 2025 Shopify Inc. See ./LICENSE and the notice in
 * ./request-listener.ts. Local changes are marked with `[react-router]` comments.
 */

/**
 * Information about the client that sent a request.
 */
export interface ClientAddress {
  /**
   * The IP address of the client that sent the request.
   *
   * When `trustProxy` is enabled, this may come from trusted proxy headers.
   *
   * [Node.js Reference](https://nodejs.org/api/net.html#socketremoteaddress)
   */
  address: string
  /**
   * The family of the client IP address.
   *
   * When `trustProxy` is enabled, this may be inferred from trusted proxy headers.
   *
   * [Node.js Reference](https://nodejs.org/api/net.html#socketremotefamily)
   */
  family: 'IPv4' | 'IPv6'
  /**
   * The remote port of the client that sent the request.
   *
   * When `trustProxy` is enabled, this may come from trusted `Forwarded` headers.
   *
   * [Node.js Reference](https://nodejs.org/api/net.html#socketremoteport)
   */
  port: number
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
export interface ErrorHandler {
  /**
   * Handles a thrown request-processing error and may return a custom response.
   */
  (error: unknown): void | Response | Promise<void | Response>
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
export interface FetchHandler {
  /**
   * Handles an incoming request and returns the response sent to the client.
   */
  (request: Request, client: ClientAddress): Response | Promise<Response>
}
