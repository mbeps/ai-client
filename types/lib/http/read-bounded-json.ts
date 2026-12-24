import type { ERROR_CODE } from "@/lib/error/error-code";

export type BoundedReadableRequest = Pick<Request, "headers" | "body" | "text">;

export type BoundedTextResult =
  | { ok: true; text: string }
  | {
      ok: false;
      status: 413;
      error: string;
      code: typeof ERROR_CODE.FILE_TOO_LARGE;
    };

export type BoundedJsonResult =
  | { ok: true; data: unknown }
  | {
      ok: false;
      status: 400 | 413;
      error: string;
      code: typeof ERROR_CODE.INVALID_INPUT | typeof ERROR_CODE.FILE_TOO_LARGE;
    };
