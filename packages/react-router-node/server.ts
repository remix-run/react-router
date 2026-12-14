import type { RequestListener } from "node:http";

import type {
  AppLoadContext,
  ServerBuild,
  UNSAFE_MiddlewareEnabled,
  RouterContextProvider,
} from "react-router";
import { createRequestHandler } from "react-router";
import type { ClientAddress } from "./vendor/node-fetch-server/fetch-handler";
import { createRequestListener as createRequestListener_ } from "./vendor/node-fetch-server/request-listener";

type MaybePromise<T> = T | Promise<T>;

export interface RequestListenerOptions {
  build: ServerBuild | (() => ServerBuild | Promise<ServerBuild>);
  getLoadContext?: (
    request: Request,
    client: ClientAddress,
  ) => UNSAFE_MiddlewareEnabled extends true
    ? MaybePromise<RouterContextProvider>
    : MaybePromise<AppLoadContext>;
  mode?: string;
}

/**
 * Creates a request listener that handles requests using Node's built-in HTTP server.
 *
 * @param options Options for creating a request listener.
 * @returns A request listener that can be used with `http.createServer`.
 */
export function createRequestListener(
  options: RequestListenerOptions,
): RequestListener {
  let handleRequest = createRequestHandler(options.build, options.mode);

  return createRequestListener_(
    async (request: Request, client: ClientAddress) => {
      let loadContext = await options.getLoadContext?.(request, client);
      return handleRequest(request, loadContext);
    },
  );
}
