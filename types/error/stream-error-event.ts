import type { AppError } from "@/types/error/app-error";

/** Error data sent by a realtime producer; legacy events may omit the code. */
export type StreamErrorEvent = {
  type: "error";
  message: string;
  code?: AppError["code"];
  ref?: string;
  retryAfterSeconds?: number;
  invalidCount?: number;
};
