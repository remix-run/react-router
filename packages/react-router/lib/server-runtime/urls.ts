import type { Path } from "../router/history";
import { isSameOrigin, validateNavigationTarget } from "../router/navigation";
import { hasInvalidProtocol } from "../router/router";

// Resolves a redirect the way the browser follows it and returns the value to
// write into a Location header or an HTML meta refresh. Same-origin targets are
// written as a path, so the request origin is never embedded. Explicit external
// targets are written as given, after the same checks that navigation uses.
// Every server-rendered redirect goes through here, so the value written is the
// one that was validated.
export function getRedirectDestination(
  location: string,
  currentUrl: URL,
): string {
  let url: URL;
  try {
    url = new URL(location, currentUrl);
  } catch {
    throw new Error("Invalid redirect location");
  }
  if (hasInvalidProtocol(url.href)) {
    throw new Error("Invalid redirect location");
  }
  validateNavigationTarget(location, location, currentUrl, "allow-explicit");
  if (isSameOrigin(url, currentUrl)) {
    // A path that starts with `//` would be read as protocol-relative. The
    // `/.` prefix keeps the same path (the URL parser drops the `.` segment)
    // and starts it with a single slash.
    let path = url.pathname.startsWith("//")
      ? `/.${url.pathname}`
      : url.pathname;
    return path + url.search + url.hash;
  }
  return location;
}

export function getNormalizedPath(
  request: Request,
  {
    // RSC requests use `.rsc` instead, so `.data` is part of their path
    stripDataSuffix = true,
  }: { stripDataSuffix?: boolean } = {},
): Path {
  let url = new URL(request.url);
  let pathname = url.pathname;

  // Strip .data suffix
  if (stripDataSuffix) {
    if (pathname.endsWith("/_.data")) {
      // Handle trailing slash URLs: /about/_.data -> /about/
      pathname = pathname.replace(/_\.data$/, "");
    } else {
      pathname = pathname.replace(/\.data$/, "");
    }
  }

  // Strip _routes param
  let searchParams = new URLSearchParams(url.search);
  searchParams.delete("_routes");
  let search = searchParams.toString();
  if (search) {
    search = `?${search}`;
  }

  // Don't touch index params here - they're needed for router matching and are
  // stripped when creating the loader/action args

  return {
    pathname,
    search,
    // No hashes on the server
    hash: "",
  };
}
