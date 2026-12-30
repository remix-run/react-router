import type { Path } from "../router/history";
import {
  validateDocumentNavigationTarget,
  validateNavigationTarget,
} from "../router/navigation";
import { hasInvalidProtocol } from "../router/router";

// Throws unless a server-rendered redirect may be written as given. External
// redirects must be explicit: a scheme, or exactly two slashes and a host.
export function validateRedirectLocation(
  location: string,
  currentUrl: URL,
): void {
  let url: URL;
  try {
    url = new URL(location, currentUrl);
  } catch {
    throw new Error("Invalid redirect location");
  }
  if (hasInvalidProtocol(url.href)) {
    throw new Error("Invalid redirect location");
  }
  // The browser may resolve the location against a different origin than
  // `currentUrl` (for example behind a proxy), so this check cannot depend on it
  validateDocumentNavigationTarget(location);
  validateNavigationTarget(location, location, currentUrl, "allow-explicit");
}

// A Location header is parsed as a URL, but a meta refresh tag is parsed by the
// refresh steps first, which skip leading whitespace and then strip one leading
// quote. That would turn the relative path `'//host/path` into `//host/path`.
// Drop the leading control characters and spaces the URL parser drops, so the
// destination matches the Location header, then prefix `./` if a quote follows.
// Unlike a Location header, a meta refresh resolves against the document's base
// URL, so a `<base href>` in the rendered document still applies.
// @react-router/dev keeps a copy in vite/prerender-redirect.ts.
export function toMetaRefreshUrl(location: string): string {
  let start = 0;
  while (location.charCodeAt(start) <= 32) start++;
  let trimmed = location.slice(start);
  return /^["']/.test(trimmed) ? `./${trimmed}` : trimmed;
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

  let search = url.search;
  if (url.searchParams.has("_routes")) {
    let fields = search
      .slice(1)
      .split("&")
      .filter((field) => !new URLSearchParams(`?${field}`).has("_routes"));
    search = fields.length ? `?${fields.join("&")}` : "";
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
