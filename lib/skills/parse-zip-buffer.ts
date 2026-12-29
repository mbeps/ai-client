import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";
import { readZipEntries } from "@/lib/utils/zip-bounds";
import type { CommonError } from "@/types/error/common-error";
import type { ZipEntry } from "@/types/lib/utils/zip-bounds";
import type { Result } from "@/types/result";

/**
 * Parses a raw ZIP buffer in-memory using the hardened shared ZIP reader
 * with strict bounds, ZIP64 rejection, and Central Directory validation.
 *
 * @param buffer - Buffer or Uint8Array of the ZIP archive.
 * @returns Result wrapping parsed list of ZipEntry objects.
 */
export function parseZipBuffer(
  buffer: Buffer | Uint8Array,
): Result<ZipEntry[], CommonError> {
  try {
    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    return ok(readZipEntries(buf));
  } catch (err) {
    if (
      err instanceof AppException &&
      err.error.code === ERROR_CODE.INVALID_INPUT
    ) {
      return fail(err.error);
    }
    return fail({
      code: ERROR_CODE.INVALID_INPUT,
      message:
        err instanceof Error ? err.message : "Failed to parse ZIP buffer",
    });
  }
}
