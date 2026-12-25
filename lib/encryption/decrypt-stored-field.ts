import { decrypt } from "@/lib/encryption/decrypt";
import { ProviderKeyCorruptedError } from "@/lib/error/provider-key-corrupted-error";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "encryption"]);

/**
 * Decrypts an encrypted database field fail-closed.
 * Returns `null` only for empty/nullish input; malformed or corrupted ciphertext
 * logs context and throws `ProviderKeyCorruptedError` instead of returning raw ciphertext.
 */
export function decryptStoredField(
  value: string | null | undefined,
  context: string,
): string | null {
  if (!value) {
    return null;
  }

  try {
    return decrypt(value);
  } catch (err) {
    log.error("Failed to decrypt stored field {context}: {error}", {
      context,
      error: err instanceof Error ? err.message : String(err),
    });
    throw new ProviderKeyCorruptedError(
      `Stored field '${context}' is corrupted.`,
    );
  }
}
