// Match invalidProtocols in react-router/lib/router/router.ts and also reject
// the legacy VBScript scheme. These utilities are not exported by react-router.
const invalidProtocols = new Set([
  "about:",
  "blob:",
  "chrome:",
  "chrome-untrusted:",
  "content:",
  "data:",
  "devtools:",
  "file:",
  "filesystem:",
  // eslint-disable-next-line no-script-url
  "javascript:",
  "vbscript:",
]);

// Keep in sync with isExplicitUrl in react-router/lib/router/navigation.ts.
// An external destination must be written on purpose: a scheme, or exactly two
// slashes followed by a host.
const EXPLICIT_SLASHES_REGEX = /^\/\/[^\\/]/;

function hasExplicitSlashes(value: string) {
  return EXPLICIT_SLASHES_REGEX.test(value.replace(/[\t\n\r]/g, ""));
}

function isExplicitUrl(location: string, url: URL) {
  if (location.startsWith("//")) {
    return hasExplicitSlashes(location);
  }
  let protocol = url.protocol.toLowerCase();
  if (!location.toLowerCase().startsWith(protocol)) {
    return false;
  }
  let rest = location.slice(protocol.length);
  return url.host === "" || (rest.startsWith("//") && hasExplicitSlashes(rest));
}

// Keep in sync with escapeAttribute in react-router/lib/dom/ssr/markup.ts.
// HTML entities work in both text and double-quoted attributes;
// JavaScript escapes do not.
function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Keep in sync with getRedirectDestination in react-router/lib/router/router.ts.
// The meta refresh parser strips a leading quote and whitespace from the URL,
// so the tag gets the destination the browser resolves, not the raw location.
function getRedirectDestination(location: string, documentUrl: URL) {
  // Parse as the browser does, including case and embedded tabs/newlines.
  let url = new URL(location, documentUrl);
  if (invalidProtocols.has(url.protocol)) {
    throw new Error(`unsafe URL protocol ${JSON.stringify(url.protocol)}`);
  }
  if (url.origin === documentUrl.origin) {
    // A path that starts with `//` would be read as protocol-relative. The
    // `/.` prefix keeps the same path and starts it with a single slash.
    let path = url.pathname.startsWith("//")
      ? `/.${url.pathname}`
      : url.pathname;
    return path + url.search + url.hash;
  }
  if (!isExplicitUrl(location, url)) {
    throw new Error("external navigation is not allowed");
  }
  return location;
}

export function getPrerenderRedirectHtml(
  response: Response,
  pathname: string,
  requestUrl: URL,
) {
  // The page is written to `${pathname}/index.html`, so the browser resolves
  // the location against that directory, not the bare pathname.
  let documentUrl = new URL(
    pathname.endsWith("/") ? pathname : `${pathname}/`,
    requestUrl,
  );
  let location: string;
  try {
    location = getRedirectDestination(
      response.headers.get("Location") ?? "",
      documentUrl,
    );
  } catch (error) {
    throw new Error(
      `Cannot prerender redirect for ${JSON.stringify(pathname)}: ${(error as Error).message}`,
    );
  }

  // A short delay causes Google to interpret the redirect as temporary.
  // https://developers.google.com/search/docs/crawling-indexing/301-redirects#metarefresh
  let delay = response.status === 302 ? 2 : 0;
  let escapedLocation = escapeHtml(location);
  let escapedPathname = escapeHtml(pathname);
  return `<!doctype html>
<head>
<title>Redirecting to: ${escapedLocation}</title>
<meta http-equiv="refresh" content="${delay};url=${escapedLocation}">
<meta name="robots" content="noindex">
</head>
<body>
  <a href="${escapedLocation}">
    Redirecting from <code>${escapedPathname}</code> to <code>${escapedLocation}</code>
  </a>
</body>
</html>`;
}
