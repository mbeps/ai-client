import type { ERROR_CODE } from "@/lib/error/error-code";
import type { CommonError } from "@/types/error/common-error";

export type TestProviderConnectionSuccess = {
  readonly connected: true;
};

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
