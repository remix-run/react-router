import type {
  AppLoadContext,
  UNSAFE_MiddlewareEnabled as MiddlewareEnabled,
  ServerBuild,
  RouterContextProvider,
} from "react-router";
import { createRequestHandler as createReactRouterRequestHandler } from "react-router";
import { readableStreamToString } from "@react-router/node";
import type {
  APIGatewayProxyEventHeaders,
  APIGatewayProxyEventV2,
  APIGatewayProxyHandlerV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";

import { isBinaryType } from "./binaryTypes";

type MaybePromise<T> = T | Promise<T>;

/**
 * A function that returns the value to use as `context` in route `loader` and
 * `action` functions.
 *
 * You can think of this as an escape hatch that allows you to pass
 * environment/platform-specific values through to your loader/action.
 */
export type GetLoadContextFunction = (
  event: APIGatewayProxyEventV2,
) => MiddlewareEnabled extends true
  ? MaybePromise<RouterContextProvider>
  : MaybePromise<AppLoadContext>;

export type RequestHandler = APIGatewayProxyHandlerV2;

/**
 * Returns a request handler for Architect that serves the response using
 * React Router.
 */
export function createRequestHandler({
  build,
  getLoadContext,
  mode = process.env.NODE_ENV,
  // TODO(v8): Remove this flag and make this the default behavior
  useRequestContextDomainName = false,
}: {
  build: ServerBuild;
  getLoadContext?: GetLoadContextFunction;
  mode?: string;
  useRequestContextDomainName?: boolean;
}): RequestHandler {
  let handleRequest = createReactRouterRequestHandler(build, mode);

  return async (event) => {
    // URL parsing treats a literal backslash in the path as a forward slash and
    // removes some control characters, so reject them rather than route on a
    // path that differs from the one received
    // eslint-disable-next-line no-control-regex
    if (/[\\\x00-\x1f]/.test(event.rawPath)) {
      return {
        statusCode: 400,
        headers: { "Content-Type": "text/plain" },
        body: "Bad Request",
      };
    }

    let request = createReactRouterRequest(event, useRequestContextDomainName);
    let loadContext = await getLoadContext?.(event);

    let response = await handleRequest(request, loadContext);

    return sendReactRouterResponse(response);
  };
}

export function createReactRouterRequest(
  event: APIGatewayProxyEventV2,
  useRequestContextDomainName: boolean = false,
): Request {
  let rawHost = useRequestContextDomainName
    ? event.requestContext.domainName || event.headers.host || ""
    : event.headers["x-forwarded-host"] || event.headers.host || "";
  let [hostname, portStr] = rawHost.split(":");
  hostname = hostname.split(/[\\/?#@]/)[0] || "localhost";
  let hostPort = Number.parseInt(portStr ?? "", 10);
  let port = Number.isSafeInteger(hostPort) ? hostPort : undefined;
  let host = `${hostname}${port ? `:${port}` : ""}`;
  let search = event.rawQueryString.length ? `?${event.rawQueryString}` : "";
  let scheme = process.env.ARC_SANDBOX ? "http" : "https";
  let url = new URL(`${scheme}://${host}${event.rawPath}${search}`);
  let isFormData = event.headers["content-type"]?.includes(
    "multipart/form-data",
  );
  // Note: No current way to abort these for Architect, but our router expects
  // requests to contain a signal, so it can detect aborted requests
  let controller = new AbortController();

  return new Request(url.href, {
    method: event.requestContext.http.method,
    headers: createReactRouterHeaders(event.headers, event.cookies),
    signal: controller.signal,
    body:
      event.body && event.isBase64Encoded
        ? isFormData
          ? Buffer.from(event.body, "base64")
          : Buffer.from(event.body, "base64").toString()
        : event.body,
  });
}

export function createReactRouterHeaders(
  requestHeaders: APIGatewayProxyEventHeaders,
  requestCookies?: string[],
): Headers {
  let headers = new Headers();

  for (let [header, value] of Object.entries(requestHeaders)) {
    if (value) {
      headers.append(header, value);
    }
  }

  if (requestCookies) {
    headers.append("Cookie", requestCookies.join("; "));
  }

  return headers;
}

export async function sendReactRouterResponse(
  nodeResponse: Response,
): Promise<APIGatewayProxyStructuredResultV2> {
  let cookies: string[] = [];

  // Arc/AWS API Gateway will send back set-cookies outside of response headers.
  for (let [key, value] of nodeResponse.headers.entries()) {
    if (key.toLowerCase() === "set-cookie") {
      cookies.push(value);
    }
  }

  if (cookies.length) {
    nodeResponse.headers.delete("Set-Cookie");
  }

  let contentType = nodeResponse.headers.get("Content-Type");
  let isBase64Encoded = isBinaryType(contentType);
  let body: string | undefined;

  if (nodeResponse.body) {
    if (isBase64Encoded) {
      body = await readableStreamToString(nodeResponse.body, "base64");
    } else {
      body = await nodeResponse.text();
    }
  }

  return {
    statusCode: nodeResponse.status,
    headers: Object.fromEntries(nodeResponse.headers.entries()),
    cookies,
    body,
    isBase64Encoded,
  };
}
