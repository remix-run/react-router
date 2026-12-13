function normalizeBasePathname(base: string | undefined): string {
  if (!base || base === "/") {
    return "/";
  }

  let basePathname: string;
  if (base.startsWith("/") && !base.startsWith("//")) {
    basePathname = new URL(base, "http://localhost").pathname;
  } else {
    try {
      basePathname = new URL(base).pathname;
    } catch {
      return "/";
    }
  }

  return basePathname.replace(/\/+$/, "") || "/";
}

/**
 * Check whether React Router's `basename` starts with Vite's `base` on a
 * path-segment boundary, normalizing trailing slashes on both values.
 */
export function basenameStartsWithBase(
  basename: string,
  base: string,
): boolean {
  let normalizedBasename = basename.endsWith("/") ? basename : `${basename}/`;
  let normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return normalizedBasename.startsWith(normalizedBase);
}

/**
 * Strip Vite's `base` pathname prefix from a URL pathname when it matches on a
 * path-segment boundary, returning `null` if it does not match.
 *
 * Returns `pathname` unchanged when `base` is `"/"` or relative (`"./"` / `""`).
 */
export function stripViteBase(
  pathname: string,
  base: string | undefined,
): string | null {
  let basePathname = normalizeBasePathname(base);
  if (basePathname === "/") {
    return pathname;
  }

  if (!pathname.toLowerCase().startsWith(basePathname.toLowerCase())) {
    return null;
  }

  let nextChar = pathname.charAt(basePathname.length);
  if (nextChar && nextChar !== "/") {
    return null;
  }

  return pathname.slice(basePathname.length) || "/";
}

/**
 * Resolve the output pathname relative to Vite's client build directory
 * (`build/client`), stripping Vite's `base` prefix when present.
 */
export function getPrerenderOutputPathname(
  pathname: string,
  base: string | undefined,
): string {
  return stripViteBase(pathname, base) ?? pathname;
}
