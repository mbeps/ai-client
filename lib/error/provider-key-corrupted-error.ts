import { ERROR_CODE } from "@/lib/error/error-code";

/**
 * Error thrown when provider credentials (API key, headers) fail to decrypt.
 * Indicates stored credentials are corrupted or the encryption key has changed.
 *
 * @author Maruf Bepary
 */
export class ProviderKeyCorruptedError extends Error {
  readonly code = ERROR_CODE.PROVIDER_KEY_CORRUPTED;

  constructor(message = "Provider credentials are invalid or corrupted") {
    super(message);
    this.name = "ProviderKeyCorruptedError";
  }
}
