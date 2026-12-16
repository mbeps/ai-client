import { ERROR_CODE } from "@/lib/error/error-code";

/**
 * Error thrown when an AI provider or model is not configured or enabled.
 * Occurs when user attempts to use a provider without setting up credentials or enabling models.
 *
 * @author Maruf Bepary
 */
export class ProviderNotConfiguredError extends Error {
  readonly code = ERROR_CODE.PROVIDER_NOT_CONFIGURED;

  constructor(message = "No AI provider/model configured for this request") {
    super(message);
    this.name = "ProviderNotConfiguredError";
  }
}
