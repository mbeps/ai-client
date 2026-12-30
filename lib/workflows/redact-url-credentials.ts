import { REDACTED_HEADER_VALUE } from "@/config/workflow-redaction";
import { SENSITIVE_QUERY_PARAM_NAMES } from "@/schemas/providers/mcp-server";

const MUSTACHE_PLACEHOLDER_RE = /\{\{[^}]*\}\}/g;
const MUSTACHE_TOKEN_PREFIX = "__ai_client_mustache_";
const REDACTION_TOKEN = "__ai_client_redacted_sentinel__";

/**
 * Redacts embedded userinfo and sensitive query parameter values in URLs
 * while preserving `{{mustache}}` template placeholders intact without percent-encoding.
 */
export function redactUrlCredentials(
  rawUrl: string,
  replacement = REDACTED_HEADER_VALUE,
): string {
  if (!rawUrl) {
    return rawUrl;
  }

  const placeholders: string[] = [];
  const tokenized = rawUrl.replace(MUSTACHE_PLACEHOLDER_RE, (match) => {
    const token = `${MUSTACHE_TOKEN_PREFIX}${placeholders.length}__`;
    placeholders.push(match);
    return token;
  });

  let parsed: URL;
  try {
    parsed = new URL(tokenized);
  } catch {
    return rawUrl;
  }

  let changed = false;
  if (parsed.username) {
    parsed.username = replacement === "" ? "" : REDACTION_TOKEN;
    changed = true;
  }
  if (parsed.password) {
    parsed.password = replacement === "" ? "" : REDACTION_TOKEN;
    changed = true;
  }
  for (const key of new Set(parsed.searchParams.keys())) {
    if (SENSITIVE_QUERY_PARAM_NAMES.has(key.toLowerCase())) {
      parsed.searchParams.set(key, REDACTION_TOKEN);
      changed = true;
    }
  }

  if (!changed) {
    return rawUrl;
  }

  let output = parsed.toString().replaceAll(REDACTION_TOKEN, replacement);
  for (let i = 0; i < placeholders.length; i++) {
    const token = `${MUSTACHE_TOKEN_PREFIX}${i}__`;
    output = output
      .replaceAll(encodeURIComponent(token), placeholders[i]!)
      .replaceAll(token, placeholders[i]!);
  }

  return output;
}
