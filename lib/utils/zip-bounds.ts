import { inflateRawSync, inflateSync } from "node:zlib";
import { SKILL_BUNDLE_MAX_BYTES } from "@/config/skills";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "utils", "zip-bounds"]);

/** Maximum number of entries allowed in a single ZIP archive. */
export const MAX_ZIP_ENTRIES = 200;

/** Default cumulative decompressed byte cap across all entries in a ZIP archive. */
export const DEFAULT_MAX_ZIP_BYTES = SKILL_BUNDLE_MAX_BYTES;

/**
 * Throws `INVALID_INPUT` when the declared ZIP entry count exceeds `maxEntries`.
 *
 * @param totalEntries - Entry count from the ZIP Central Directory
 * @param maxEntries - Maximum allowed entries (defaults to `MAX_ZIP_ENTRIES`)
 */
export function assertZipEntryCountWithinLimit(
  totalEntries: number,
  maxEntries = MAX_ZIP_ENTRIES,
): void {
  if (totalEntries > maxEntries) {
    throw new AppException({
      code: ERROR_CODE.INVALID_INPUT,
      message: `ZIP archive contains too many entries (max ${maxEntries})`,
    });
  }
}

/**
 * Decompresses a single ZIP entry slice with strict method and remaining-byte bounds.
 * Rejects unsupported compression methods and any output exceeding `remainingBytes`.
 *
 * @param rawData - Compressed (or stored) entry bytes
 * @param compressionMethod - ZIP compression method (0 = Store, 8 = Deflate)
 * @param fileName - Entry path for diagnostic logging
 * @param remainingBytes - Remaining cumulative decompressed byte budget
 * @returns Decompressed entry buffer
 */
export function boundedInflateZipSlice(
  rawData: Buffer,
  compressionMethod: number,
  fileName: string,
  remainingBytes: number,
): Buffer {
  if (remainingBytes < 0) {
    throw new AppException({
      code: ERROR_CODE.INVALID_INPUT,
      message: "ZIP archive exceeds maximum decompressed size",
    });
  }

  if (compressionMethod === 0) {
    if (rawData.length > remainingBytes) {
      throw new AppException({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid or oversized ZIP entry",
      });
    }
    return Buffer.from(rawData);
  }

  if (compressionMethod !== 8) {
    throw new AppException({
      code: ERROR_CODE.INVALID_INPUT,
      message: `Unsupported ZIP compression method (${compressionMethod})`,
    });
  }

  const maxOutputLength = Math.max(0, remainingBytes);
  try {
    return inflateRawSync(rawData, { maxOutputLength });
  } catch {
    try {
      return inflateSync(rawData, { maxOutputLength });
    } catch (err) {
      log.error("Failed to decompress {fileName} in zip: {error}", {
        fileName,
        error: (err as Error).message,
      });
      throw new AppException({
        code: ERROR_CODE.INVALID_INPUT,
        message: "Invalid or oversized ZIP entry",
      });
    }
  }
}
