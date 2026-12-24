import type { ERROR_CODE } from "@/lib/error/error-code";
import type { CommonError } from "@/types/error/common-error";

export type SyncProviderModelsResult = {
  added: number;
  unchanged: number;
  deleted: number;
  limitExceeded?: boolean;
  totalDiscovered?: number;
};

export type SyncProviderModelsError =
  | CommonError
  | {
      readonly code: typeof ERROR_CODE.MODEL_MALFORMED_ID;
      readonly message: string;
      readonly invalidCount: number;
    }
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
