import { decryptStoredField } from "@/lib/encryption/decrypt-stored-field";

/**
 * Decrypts an encrypted provider field (API key, headers) with error handling.
 * Returns `fallback` if field is empty; throws `ProviderKeyCorruptedError` on corruption.
 *
 * @param value - Encrypted field value from database
 * @param fallback - Default value to return if field is empty (e.g., "{}" for headers)
 * @param field - Field name for error logging context
 * @param providerId - Provider ID for error context
 * @returns Decrypted field value or fallback
 * @author Maruf Bepary
 */
export function decryptProviderField(
  value: string | null,
  fallback: string | null,
  field: string,
  providerId: string,
): string | null {
  if (!value) return fallback;

  return decryptStoredField(value, `provider.${providerId}.${field}`);
}
