import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { isBlockedUrl } from "@/lib/mcp/url-guard/is-blocked-url";

const MAX_REDIRECTS = 5;
const CROSS_ORIGIN_STRIPPED_HEADERS = new Set([
  "authorization",
  "cookie",
  "proxy-authorization",
  "x-api-key",
  "api-key",
  "content-type",
  "content-length",
  "transfer-encoding",
]);

function stripHeaders(
  headers: HeadersInit | undefined,
  names: Set<string>,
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
    if (mergedInit.signal === undefined && input.signal?.aborted) {
      mergedInit.signal = input.signal;
    }
    return {
      url: input.url,
      init: mergedInit,
      redirectMode: init?.redirect ?? input.redirect ?? "follow",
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
 * Fetch wrapper with SSRF protection on hop 0 and every redirect hop.
 * Honors `init.redirect` (`"error"` throws `FORBIDDEN` on 3xx, `"manual"` returns 3xx),
 * blocks `https:` -> `http:` downgrades, strips sensitive headers and body on cross-origin
 * redirects, and normalizes 301/302/303 method transitions.
 *
 * @param input - Target URL or Request
 * @param init - Request options
 * @returns Settled HTTP Response
 * @throws {AppException} On blocked SSRF targets, disallowed redirects, or redirect limit exceeded
 * @author Maruf Bepary
 */
export async function fetchWithSsrfGuard(
  input: string | URL | Request,
  init?: RequestInit,
  options?: {
    onFinalUrl?: (url: string) => void;
    stripAllHeadersOnCrossOrigin?: boolean;
  },
): Promise<Response> {
  const extracted = extractInitialRequest(input, init);
  let currentUrl = extracted.url;
  let currentInit = extracted.init;
  const redirectMode = extracted.redirectMode;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (await isBlockedUrl(currentUrl)) {
      throw new AppException({
        code: ERROR_CODE.FORBIDDEN,
        message: `Blocked URL: "${currentUrl}" points to a blocked/internal address`,
      });
    }

    const response = await fetch(currentUrl, {
      ...currentInit,
      redirect: "manual",
    });

    if (response.status >= 300 && response.status < 400) {
      if (redirectMode === "manual") {
        options?.onFinalUrl?.(currentUrl);
        return response;
      }
      if (redirectMode === "error") {
        await response.body?.cancel().catch(() => {});
        throw new AppException({
          code: ERROR_CODE.FORBIDDEN,
          message: "Redirects are not allowed for this request",
        });
      }

      const location = response.headers.get("location");
      if (!location) {
        options?.onFinalUrl?.(currentUrl);
        return response;
      }

      const prevParsed = new URL(currentUrl);
      const nextParsed = new URL(location, currentUrl);

      if (await isBlockedUrl(nextParsed.href)) {
        await response.body?.cancel().catch(() => {});
        throw new AppException({
          code: ERROR_CODE.FORBIDDEN,
          message: `Redirect destination "${nextParsed.href}" points to a blocked/internal address`,
        });
      }

      if (prevParsed.protocol === "https:" && nextParsed.protocol === "http:") {
        await response.body?.cancel().catch(() => {});
        throw new AppException({
          code: ERROR_CODE.FORBIDDEN,
          message: "Blocked URL: HTTPS to HTTP redirect downgrade",
        });
      }

      await response.body?.cancel().catch(() => {});

      if (nextParsed.origin !== prevParsed.origin) {
        currentInit = {
          ...currentInit,
          headers: options?.stripAllHeadersOnCrossOrigin
            ? {}
            : stripHeaders(currentInit.headers, CROSS_ORIGIN_STRIPPED_HEADERS),
          body: undefined,
        };
      }

      const method = (currentInit.method ?? "GET").toUpperCase();
      const shouldConvertToGet =
        response.status === 303
          ? method !== "GET" && method !== "HEAD"
          : (response.status === 301 || response.status === 302) &&
            method === "POST";

      if (shouldConvertToGet) {
        currentInit = {
          ...currentInit,
          method: "GET",
          body: undefined,
          headers: stripHeaders(
            currentInit.headers,
            new Set(["content-type", "content-length"]),
          ),
        };
      }

      currentUrl = nextParsed.href;
      continue;
    }

    options?.onFinalUrl?.(currentUrl);
    return response;
  }

  throw new AppException({
    code: ERROR_CODE.UPSTREAM_HTTP,
    message: `Too many redirects (limit: ${MAX_REDIRECTS})`,
  });
}
