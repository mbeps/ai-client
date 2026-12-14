import { decryptProviderField } from "@/lib/chat/decrypt-provider-field";
import { parseProviderHeaders } from "@/lib/providers/parse-provider-headers";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";
import type { ProviderRecord } from "@/types/provider/provider-record";

/**
 * Decrypts a provider database row and returns a usable ProviderRecord. Decrypts the `apiKey` and `headers` fields from the database row using AES-256-GCM. Handles both encrypted and null values gracefully. If decryption fails, logs error and throws ProviderKeyCorruptedError. Decryption flow: 1. If apiKey is set, decrypt it; throw if decryption fails 2. If headers is set, decrypt and parse; throw if decryption fails 3. Return ProviderRecord with decrypted credentials in memory.
 *
 * @param row - The database row to decode
 * @returns Complete provider record with decrypted credentials - `apiKey`: decrypted string or null - `headers`: decrypted parsed object or empty object
 * @author Maruf Bepary
 */
export function decodeProviderRecord(row: AiProviderRow): ProviderRecord {
  const apiKey = decryptProviderField(row.apiKey, null, "apiKey", row.id);
  const decryptedHeaders = decryptProviderField(
    row.headers,
    null,
    "headers",
    row.id,
  );
  const headers = parseProviderHeaders(decryptedHeaders);

  return { row, apiKey, headers };
}
