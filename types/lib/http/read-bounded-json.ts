import type { ERROR_CODE } from "@/lib/error/error-code";

/** Minimal Request surface needed to read a body with a byte cap. */
export type BoundedReadableRequest = Pick<Request, "headers" | "body" | "text">;

/** Result of reading a request body as text within the allowed byte limit. */
export type BoundedTextResult =
  | { ok: true; text: string }
  | {
      ok: false;
      status: 413;
      error: string;
      code: typeof ERROR_CODE.FILE_TOO_LARGE;
    };

/** Result of reading and parsing a JSON request body within the allowed byte limit. */
export type BoundedJsonResult =
  | { ok: true; data: unknown }
  | {
      ok: false;
      status: 400 | 413;
      error: string;
      code: typeof ERROR_CODE.INVALID_INPUT | typeof ERROR_CODE.FILE_TOO_LARGE;
    };
