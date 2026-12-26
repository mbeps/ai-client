import type { ERROR_CODE } from "@/lib/error/error-code";
import type { CommonError } from "@/types/error/common-error";

/** Success payload returned when a provider connection test succeeds. */
export type TestProviderConnectionSuccess = {
  readonly connected: true;
};

/** Error union returned when a provider connection test fails. */
export type TestProviderConnectionError =
  | CommonError
  | {
      readonly code: typeof ERROR_CODE.UPSTREAM_HTTP;
      readonly message: string;
      readonly status?: number;
      readonly url?: string;
    }
  | {
      readonly code: typeof ERROR_CODE.PROVIDER_KEY_CORRUPTED;
      readonly message: string;
    };
