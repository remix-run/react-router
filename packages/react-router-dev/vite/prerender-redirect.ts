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

// Keep in sync with validateDocumentNavigationTarget in
// react-router/lib/router/navigation.ts. An external destination must be
// explicit: a scheme, or exactly two slashes followed by a host. Anything else
// that a browser would read as another origin is rejected.
const ABSOLUTE_URL_REGEX = /^(?:[a-z][a-z0-9+.-]*:|[\\/]{2})/i;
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

function isImplicitExternal(location: string) {
  // The URL parser drops tabs, newlines, and leading control characters
  let normalized = location.replace(/[\t\n\r]/g, "");
  let start = 0;
  while (normalized.charCodeAt(start) <= 32) start++;
  if (!ABSOLUTE_URL_REGEX.test(normalized.slice(start))) {
    return false;
  }
  try {
    return !isExplicitUrl(location, new URL(location, "http://localhost"));
  } catch {
    return false;
  }
}

// Keep in sync with toMetaRefreshUrl in react-router/lib/server-runtime/urls.ts.
// A meta refresh tag skips leading whitespace and strips one leading quote
// before it parses the URL. Drop the leading control characters and spaces the
// URL parser drops, then prefix `./` if a quote follows, so the destination is
// unchanged.
function toMetaRefreshUrl(location: string) {
  let start = 0;
  while (location.charCodeAt(start) <= 32) start++;
  let trimmed = location.slice(start);
  return /^["']/.test(trimmed) ? `./${trimmed}` : trimmed;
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

export function getPrerenderRedirectHtml(response: Response, pathname: string) {
  let location = response.headers.get("Location") ?? "";
  let protocol: string | undefined;
  try {
    // Parse as the browser does, including case and embedded tabs/newlines.
    protocol = new URL(location).protocol;
  } catch {
    // Relative URLs do not have a protocol.
  }
  if (protocol && invalidProtocols.has(protocol)) {
    throw new Error(
      `Cannot prerender redirect for ${JSON.stringify(pathname)}: unsafe URL protocol ${JSON.stringify(protocol)}`,
    );
  }
  if (isImplicitExternal(location)) {
    throw new Error(
      `Cannot prerender redirect for ${JSON.stringify(pathname)}: external navigation is not allowed`,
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
<meta http-equiv="refresh" content="${delay};url=${escapeHtml(toMetaRefreshUrl(location))}">
<meta name="robots" content="noindex">
</head>
<body>
  <a href="${escapedLocation}">
    Redirecting from <code>${escapedPathname}</code> to <code>${escapedLocation}</code>
  </a>
</body>
</html>`;
}
