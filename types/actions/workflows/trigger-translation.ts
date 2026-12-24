import type { ERROR_CODE } from "@/lib/error/error-code";
import type { CommonError } from "@/types/error/common-error";

export type TriggerTranslationError =
  | CommonError
  | {
      readonly code: typeof ERROR_CODE.UNSUPPORTED_FILE_TYPE;
      readonly message: string;
    };
