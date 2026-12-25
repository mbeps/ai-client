/**
 * Sentinel value returned to non-owner workflow editors in place of raw
 * `http_request` header values. Zero-width space delimiters prevent collisions
 * with literal user-entered strings while rendering visually as `[REDACTED]`.
 */
export const REDACTED_HEADER_VALUE = "\u200B[REDACTED]\u200B";
