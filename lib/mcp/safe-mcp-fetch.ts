import { fetchWithSsrfGuard } from "@/lib/network/safe-fetch";

/**
 * When an MCP server request was redirected across origins and returns 401 Unauthorized,
 * any `resource_metadata="..."` URL in WWW-Authenticate that doesn't match the initial origin
 * will cause @ai-sdk/mcp's `assertResourceMetadataUrlSameOrigin` to fail.
 *
 * Stripping cross-origin `resource_metadata` allows @ai-sdk/mcp to fall back to discovering
 * metadata through `safeMcpFetch`, which follows redirects and invokes `validateResourceURL`.
 *
 * @param response - The original HTTP response
 * @param initialUrl - The URL of the original request
 * @param finalUrl - The URL of the final response after redirects
 * @returns A new Response object with sanitized headers if necessary
 * @author Maruf Bepary
 */
function sanitizeCrossOriginAuthResponse(
  response: Response,
  initialUrl: string,
  finalUrl: string,
): Response {
  if (response.status !== 401) {
    return response;
  }

  let initialOrigin: string;
  let finalOrigin: string;
  try {
    initialOrigin = new URL(initialUrl).origin;
    finalOrigin = new URL(finalUrl).origin;
  } catch {
    return response;
  }

  if (initialOrigin === finalOrigin) {
    return response;
  }

  const authHeader = response.headers.get("www-authenticate");
  if (!authHeader || !/resource_metadata=/i.test(authHeader)) {
    return response;
  }

  const resourceMatch = authHeader.match(
    /(?:^|[,\s])resource_metadata=(?:"([^"]*)"|([^\s,]+))/i,
  );
  const rawMetadataUrl = resourceMatch?.[1] ?? resourceMatch?.[2];
  if (rawMetadataUrl !== undefined) {
    try {
      const metaOrigin = new URL(rawMetadataUrl).origin;
      if (metaOrigin === initialOrigin) {
        return response;
      }
    } catch {
      // Invalid URL in resource_metadata, fall through to sanitize
    }
  }

  const cleanedHeader = authHeader
    .replace(/(?:^|[,\s])resource_metadata="?[^",]+"?(?=,|$|\s)/gi, "")
    .replace(/^\s*,\s*|,\s*$/g, "")
    .replace(/(Bearer)\s*,?\s*/gi, "$1 ")
    .replace(/,\s*,/g, ", ")
    .replace(/\s+/g, " ")
    .trim();

  const newHeaders = new Headers(response.headers);
  if (cleanedHeader) {
    newHeaders.set("www-authenticate", cleanedHeader);
  } else {
    newHeaders.delete("www-authenticate");
  }

  return new Proxy(response, {
    get(target, prop) {
      if (prop === "headers") {
        return newHeaders;
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/**
 * Custom fetch wrapper for MCP HTTP transports.
 * Safely follows HTTP redirects (e.g. www to non-www, HTTP to HTTPS, canonical paths)
 * while re-validating every redirect target IP against SSRF rules via isBlockedUrl().
 *
 * @param input - Target resource URL or Request
 * @param init - Request options
 * @returns Settled HTTP Response
 * @throws {Error} When a redirect destination resolves to an internal/private IP or redirect limit is exceeded
 * @author Maruf Bepary
 */
export async function safeMcpFetch(
  input: string | URL | Request,
  init?: RequestInit,
  options?: { extraStrippedHeaders?: ReadonlySet<string> },
): Promise<Response> {
  const initialUrl =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;

  let finalUrl = initialUrl;
  const response = await fetchWithSsrfGuard(input, init, {
    onFinalUrl: (url) => {
      finalUrl = url;
    },
    extraStrippedHeaders: options?.extraStrippedHeaders,
  });
  return sanitizeCrossOriginAuthResponse(response, initialUrl, finalUrl);
}
