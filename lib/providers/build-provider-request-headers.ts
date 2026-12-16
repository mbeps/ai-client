/**
 * Builds HTTP headers for provider API requests, injecting `Authorization: Bearer <apiKey>`
 * only when `apiKey` is present and no case-insensitive `authorization` header is already set.
 *
 * @param decoded - Decrypted provider credentials and custom headers
 * @returns Merged request header dictionary without duplicate Authorization headers
 * @author Maruf Bepary
 */
export function buildProviderRequestHeaders(decoded: {
  apiKey: string | null;
  headers: Record<string, string>;
}): Record<string, string> {
  const hasCustomAuth = Object.keys(decoded.headers).some(
    (key) => key.toLowerCase() === "authorization",
  );
  return {
    ...(decoded.apiKey && !hasCustomAuth
      ? { Authorization: `Bearer ${decoded.apiKey}` }
      : {}),
    ...decoded.headers,
  };
}
