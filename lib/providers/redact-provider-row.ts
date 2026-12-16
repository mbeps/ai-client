import type { AiProviderRow } from "@/types/provider/ai-provider-row";

/**
 * Redacts encrypted `apiKey` and `headers` on a provider row before returning it
 * from Server Actions to the client.
 */
export function redactProviderRow(row: AiProviderRow): AiProviderRow {
  return {
    ...row,
    apiKey: row.apiKey ? "[REDACTED]" : null,
    headers: row.headers ? "[REDACTED]" : null,
  };
}
