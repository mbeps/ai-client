import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { isBlockedUrl } from "@/lib/mcp/url-guard/is-blocked-url";

const MAX_REDIRECTS = 5;
const CROSS_ORIGIN_STRIPPED_HEADERS: ReadonlySet<string> = new Set([
  "authorization",
  "cookie",
  "proxy-authorization",
  "x-api-key",
  "api-key",
  "x-auth-token",
  "private-token",
  "x-access-token",
  "content-type",
  "content-length",
  "transfer-encoding",
]);

/**
 * Builds the set of header names stripped on cross-origin redirects.
 *
 * @param extra - Optional additional header names to strip
 * @returns Merged lowercase header name set
 */
function buildCrossOriginStrippedSet(
  extra?: ReadonlySet<string>,
): ReadonlySet<string> {
  if (!extra || extra.size === 0) return CROSS_ORIGIN_STRIPPED_HEADERS;
  const merged = new Set(CROSS_ORIGIN_STRIPPED_HEADERS);
  for (const name of extra) {
    merged.add(name.toLowerCase());
  }
  return merged;
}

/**
 * Cancels a response body stream while ignoring cleanup errors.
 *
 * @param response - Fetch response whose body should be cancelled
 */
async function cancelResponseBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Ignore body cancellation failures during redirect/abort cleanup
  }
}

/**
 * Returns a copy of `headers` with all specified lowercase header names removed.
 *
 * @param headers - Original fetch headers input
 * @param names - Set of lowercase header names to exclude
 * @returns Filtered headers, or `undefined` when input was absent
 */
function stripHeaders(
  headers: HeadersInit | undefined,
  names: ReadonlySet<string>,
): HeadersInit | undefined {
  if (!headers) return undefined;
  if (headers instanceof Headers) {
    const next = new Headers(headers);
    for (const name of names) {
      next.delete(name);
    }
    return next;
  }
  if (Array.isArray(headers)) {
    return headers.filter(([key]) => !names.has(key.toLowerCase()));
  }
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!names.has(key.toLowerCase())) {
      next[key] = value;
    }
  }
  return next;
}

/**
 * Normalizes a `fetch` input/init pair into a URL, cloned `RequestInit`, and redirect mode.
 *
 * @param input - URL string, `URL` object, or `Request` instance
 * @param init - Optional fetch request options
 * @returns Normalized request descriptor
 */
function extractInitialRequest(
  input: string | URL | Request,
  init?: RequestInit,
): { url: string; init: RequestInit; redirectMode: RequestRedirect } {
  if (input instanceof Request) {
    const mergedInit: RequestInit = { ...init };
    if (mergedInit.method === undefined && input.method !== "GET") {
      mergedInit.method = input.method;
    }
    if (mergedInit.headers === undefined && [...input.headers].length > 0) {
      mergedInit.headers = input.headers;
    }
    if (mergedInit.body === undefined && input.body !== null) {
      mergedInit.body = input.body;
    }
    if (mergedInit.signal === undefined && input.signal) {
      mergedInit.signal = input.signal;
    }
    return {
      url: input.url,
      init: mergedInit,
      redirectMode: init?.redirect ?? input.redirect,
    };
  }

  const url = typeof input === "string" ? input : input.href;
  return {
    url,
    init: { ...init },
    redirectMode: init?.redirect ?? "follow",
  };
}

/**
 * Resolves the next redirect target URL and sanitized request options for a redirect response.
 *
 * @param response - Redirect HTTP response
 * @param currentUrl - URL that produced the redirect
 * @param currentInit - Request init used for the current hop
 * @param redirectMode - Effective redirect handling mode
 * @param options - Optional cross-origin header stripping options
 * @returns Next hop descriptor, or `null` when no redirect should be followed
 */
async function resolveNextRedirectHop(
  response: Response,
  currentUrl: string,
  currentInit: RequestInit,
  redirectMode: RequestRedirect,
  options?: {
    stripAllHeadersOnCrossOrigin?: boolean;
    extraStrippedHeaders?: ReadonlySet<string>;
  },
): Promise<{ url: string; init: RequestInit } | null> {
  if (redirectMode === "manual") return null;
  if (redirectMode === "error") {
    await cancelResponseBody(response);
    throw new AppException({
      code: ERROR_CODE.FORBIDDEN,
      message: "Redirects are not allowed for this request",
    });
  }

  const location = response.headers.get("location");
  if (!location) return null;

  let nextParsed: URL;
  try {
    nextParsed = new URL(location, currentUrl);
  } catch {
    await cancelResponseBody(response);
    throw new AppException({
      code: ERROR_CODE.UPSTREAM_HTTP,
      message: "Invalid redirect location",
    });
  }

  if (await isBlockedUrl(nextParsed.href)) {
    await cancelResponseBody(response);
    throw new AppException({
      code: ERROR_CODE.FORBIDDEN,
      message: `Redirect destination "${nextParsed.href}" points to a blocked/internal address`,
    });
  }

  const prevParsed = new URL(currentUrl);
  if (prevParsed.protocol === "https:" && nextParsed.protocol === "http:") {
    await cancelResponseBody(response);
    throw new AppException({
      code: ERROR_CODE.FORBIDDEN,
      message: "Blocked URL: HTTPS to HTTP redirect downgrade",
    });
  }

  await cancelResponseBody(response);

  let nextInit = currentInit;
  if (nextParsed.origin !== prevParsed.origin) {
    nextInit = {
      ...nextInit,
      headers: options?.stripAllHeadersOnCrossOrigin
        ? {}
        : stripHeaders(
            nextInit.headers,
            buildCrossOriginStrippedSet(options?.extraStrippedHeaders),
          ),
      body: undefined,
    };
  }

  const method = (nextInit.method ?? "GET").toUpperCase();
  const shouldConvertToGet =
    response.status === 303
      ? method !== "GET" && method !== "HEAD"
      : (response.status === 301 || response.status === 302) &&
        method === "POST";

  if (shouldConvertToGet) {
    nextInit = {
      ...nextInit,
      method: "GET",
      body: undefined,
      headers: stripHeaders(
        nextInit.headers,
        new Set(["content-type", "content-length"]),
      ),
    };
  }

  return { url: nextParsed.href, init: nextInit };
}

/**
 * Fetch wrapper with SSRF protection on hop 0 and every redirect hop.
 * Honors `init.redirect` (`"error"` throws `FORBIDDEN` on 3xx, `"manual"` returns 3xx),
 * blocks `https:` -> `http:` downgrades, strips sensitive headers and body on cross-origin
 * redirects, and normalizes 301/302/303 method transitions.
 *
 * @param input - Target URL or Request
 * @param init - Request options
 * @param options - Guard options (final URL hook, cross-origin header stripping)
 * @returns Settled HTTP Response
 * @throws {AppException} On blocked SSRF targets, disallowed redirects, invalid Location, or redirect limit exceeded
 * @author Maruf Bepary
 */
export async function fetchWithSsrfGuard(
  input: string | URL | Request,
  init?: RequestInit,
  options?: {
    onFinalUrl?: (url: string) => void;
    stripAllHeadersOnCrossOrigin?: boolean;
    extraStrippedHeaders?: ReadonlySet<string>;
  },
): Promise<Response> {
  const extracted = extractInitialRequest(input, init);
  let currentUrl = extracted.url;
  let currentInit = extracted.init;
  const redirectMode = extracted.redirectMode;

  if (await isBlockedUrl(currentUrl)) {
    throw new AppException({
      code: ERROR_CODE.FORBIDDEN,
      message: `Blocked URL: "${currentUrl}" points to a blocked/internal address`,
    });
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(currentUrl, {
      ...currentInit,
      redirect: "manual",
    });

    if (response.status < 300 || response.status >= 400) {
      options?.onFinalUrl?.(currentUrl);
      return response;
    }

    const nextHop = await resolveNextRedirectHop(
      response,
      currentUrl,
      currentInit,
      redirectMode,
      options,
    );
    if (!nextHop) {
      options?.onFinalUrl?.(currentUrl);
      return response;
    }

    currentUrl = nextHop.url;
    currentInit = nextHop.init;
  }

  throw new AppException({
    code: ERROR_CODE.UPSTREAM_HTTP,
    message: `Too many redirects (limit: ${MAX_REDIRECTS})`,
  });
}
