import type { ERROR_CODE } from "@/lib/error/error-code";

type ErrorCode = (typeof ERROR_CODE)[keyof typeof ERROR_CODE];

interface ErrorMetadata {
  INTERNAL: { readonly ref: string };
  INVALID_INPUT: { readonly issues?: readonly string[] };
  MODEL_MALFORMED_ID: { readonly invalidCount: number };
  RATE_LIMIT: { readonly retryAfterSeconds?: number };
  UPSTREAM_HTTP: { readonly status?: number; readonly url?: string };
}

/** Plain public failure payload, discriminated by the canonical error code. */
export type AppError = {
  [Code in ErrorCode]: {
    readonly code: Code;
    readonly message: string;
  } & (Code extends keyof ErrorMetadata ? ErrorMetadata[Code] : unknown);
}[ErrorCode];
