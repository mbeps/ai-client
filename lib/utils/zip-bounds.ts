import { inflateRawSync, inflateSync } from "node:zlib";
import { SKILL_BUNDLE_MAX_BYTES } from "@/config/skills";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { getLogger } from "@/lib/logger";
import type { ZipEntry, ZipReadOptions } from "@/types/lib/utils/zip-bounds";

const log = getLogger(["app", "utils", "zip-bounds"]);

/** Maximum number of entries allowed in a single ZIP archive. */
export const MAX_ZIP_ENTRIES = 200;

/** Default cumulative decompressed byte cap across all entries in a ZIP archive. */
const DEFAULT_MAX_ZIP_BYTES = SKILL_BUNDLE_MAX_BYTES;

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

/**
 * Checks whether a buffer begins with a known ZIP signature (`PK\x03\x04`, `PK\x05\x06`, or `PK\x07\x08`).
 *
 * @param buf - Archive buffer to inspect
 * @returns `true` if a valid ZIP magic prefix is present
 */
function isZipMagic(buf: Buffer): boolean {
  if (buf.length < 4) return false;
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) return false;
  return (
    (buf[2] === 0x03 && buf[3] === 0x04) ||
    (buf[2] === 0x05 && buf[3] === 0x06) ||
    (buf[2] === 0x07 && buf[3] === 0x08)
  );
}

/**
 * Scans backwards from the end of a ZIP buffer to locate the End of Central Directory record.
 *
 * @param buf - Archive buffer to search
 * @returns Byte offset of the EOCD record, or `-1` if not found
 */
function locateEocd(buf: Buffer): number {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen === buf.length) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Throws an `INVALID_INPUT` exception for malformed or truncated ZIP entries.
 */
function throwCorruptedZip(): never {
  throw new AppException({
    code: ERROR_CODE.INVALID_INPUT,
    message: "Invalid or corrupted ZIP entry",
  });
}

/**
 * Throws an `INVALID_INPUT` exception when a ZIP archive exceeds decompressed size limits.
 */
function throwOversizedZip(): never {
  throw new AppException({
    code: ERROR_CODE.INVALID_INPUT,
    message: "ZIP archive exceeds maximum decompressed size",
  });
}

/**
 * Reads and decompresses a single ZIP central directory entry within the remaining byte budget.
 *
 * @param buf - Full ZIP archive buffer
 * @param cdOffset - Byte offset of the current central directory header
 * @param eocdOffset - Byte offset of the End of Central Directory record
 * @param remaining - Remaining allowed decompressed bytes
 * @returns Parsed entry and byte offset of the next central directory header
 */
function readCentralDirectoryEntry(
  buf: Buffer,
  cdOffset: number,
  eocdOffset: number,
  remaining: number,
): { entry: ZipEntry; nextOffset: number } {
  const compressionMethod = buf.readUInt16LE(cdOffset + 10);
  const compressedSize = buf.readUInt32LE(cdOffset + 20);
  const uncompressedSize = buf.readUInt32LE(cdOffset + 24);
  const fileNameLen = buf.readUInt16LE(cdOffset + 28);
  const extraFieldLen = buf.readUInt16LE(cdOffset + 30);
  const fileCommentLen = buf.readUInt16LE(cdOffset + 32);
  const localHeaderOffset = buf.readUInt32LE(cdOffset + 42);
  const entryEnd = cdOffset + 46 + fileNameLen + extraFieldLen + fileCommentLen;

  if (entryEnd > eocdOffset) {
    throwCorruptedZip();
  }

  const fileName = buf.toString(
    "utf8",
    cdOffset + 46,
    cdOffset + 46 + fileNameLen,
  );

  if (
    uncompressedSize === 0xffffffff ||
    compressedSize === 0xffffffff ||
    uncompressedSize > remaining
  ) {
    throwOversizedZip();
  }

  if (
    localHeaderOffset + 30 > buf.length ||
    buf.readUInt32LE(localHeaderOffset) !== 0x04034b50
  ) {
    throwCorruptedZip();
  }

  const localFileNameLen = buf.readUInt16LE(localHeaderOffset + 26);
  const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
  const dataStart = localHeaderOffset + 30 + localFileNameLen + localExtraLen;
  const dataEnd = dataStart + compressedSize;
  if (dataEnd > buf.length) {
    throwCorruptedZip();
  }

  const decompressed = boundedInflateZipSlice(
    buf.subarray(dataStart, dataEnd),
    compressionMethod,
    fileName,
    remaining,
  );

  return {
    entry: {
      path: fileName.replace(/\\/g, "/"),
      data: decompressed,
      isDirectory: fileName.endsWith("/"),
    },
    nextOffset: entryEnd,
  };
}

/**
 * Parses all ZIP entries via the central directory while enforcing entry count and size bounds.
 *
 * @param buf - Full ZIP archive buffer
 * @param eocdOffset - Byte offset of the End of Central Directory record
 * @param maxEntries - Maximum allowed archive entries
 * @param maxUncompressedBytes - Maximum allowed total decompressed bytes
 * @returns Parsed ZIP entries
 */
function readCentralDirectory(
  buf: Buffer,
  eocdOffset: number,
  maxEntries: number,
  maxUncompressedBytes: number,
): ZipEntry[] {
  const totalEntriesOnDisk = buf.readUInt16LE(eocdOffset + 8);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  if (totalEntriesOnDisk === 0xffff || totalEntries === 0xffff) {
    throw new AppException({
      code: ERROR_CODE.INVALID_INPUT,
      message: `ZIP archive contains too many entries (max ${maxEntries})`,
    });
  }
  const expectedEntries = Math.max(totalEntriesOnDisk, totalEntries);
  assertZipEntryCountWithinLimit(expectedEntries, maxEntries);

  const cdOffsetStart = buf.readUInt32LE(eocdOffset + 16);
  if (cdOffsetStart === 0xffffffff) {
    throwOversizedZip();
  }

  const entries: ZipEntry[] = [];
  let cdOffset = cdOffsetStart;
  let totalDecompressed = 0;

  while (
    cdOffset + 46 <= eocdOffset &&
    buf.readUInt32LE(cdOffset) === 0x02014b50
  ) {
    assertZipEntryCountWithinLimit(entries.length + 1, maxEntries);
    const remaining = maxUncompressedBytes - totalDecompressed;
    const { entry, nextOffset } = readCentralDirectoryEntry(
      buf,
      cdOffset,
      eocdOffset,
      remaining,
    );
    totalDecompressed += entry.data.length;
    entries.push(entry);
    cdOffset = nextOffset;
  }

  if (entries.length !== expectedEntries) {
    throwCorruptedZip();
  }

  return entries;
}

/**
 * Parses ZIP entries sequentially from local file headers when no EOCD record is available.
 *
 * @param buf - Full ZIP archive buffer
 * @param maxEntries - Maximum allowed archive entries
 * @param maxUncompressedBytes - Maximum allowed total decompressed bytes
 * @returns Parsed ZIP entries
 */
function readLocalHeaders(
  buf: Buffer,
  maxEntries: number,
  maxUncompressedBytes: number,
): ZipEntry[] {
  if (buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) {
    throwCorruptedZip();
  }

  const entries: ZipEntry[] = [];
  let offset = 0;
  let totalDecompressed = 0;

  while (offset + 30 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
    assertZipEntryCountWithinLimit(entries.length + 1, maxEntries);

    const flags = buf.readUInt16LE(offset + 6);
    const compressionMethod = buf.readUInt16LE(offset + 8);
    const compressedSize = buf.readUInt32LE(offset + 18);
    const uncompressedSize = buf.readUInt32LE(offset + 22);
    const fileNameLen = buf.readUInt16LE(offset + 26);
    const extraFieldLen = buf.readUInt16LE(offset + 28);
    const fileName = buf.toString(
      "utf8",
      offset + 30,
      offset + 30 + fileNameLen,
    );
    const dataStart = offset + 30 + fileNameLen + extraFieldLen;
    const dataEnd = dataStart + compressedSize;

    if (
      ((flags & 0x0008) !== 0 && compressedSize === 0) ||
      dataEnd > buf.length
    ) {
      throwCorruptedZip();
    }

    const remaining = maxUncompressedBytes - totalDecompressed;
    if (
      uncompressedSize === 0xffffffff ||
      compressedSize === 0xffffffff ||
      uncompressedSize > remaining
    ) {
      throwOversizedZip();
    }

    const decompressed = boundedInflateZipSlice(
      buf.subarray(dataStart, dataEnd),
      compressionMethod,
      fileName,
      remaining,
    );
    totalDecompressed += decompressed.length;
    entries.push({
      path: fileName.replace(/\\/g, "/"),
      data: decompressed,
      isDirectory: fileName.endsWith("/"),
    });
    offset = dataEnd;
  }

  return entries;
}

/**
 * Parses and bounds-checks all entries in a ZIP buffer.
 * Rejects prefixed ZIPs, ZIP64 sentinels, mismatched entry counts, and decompression bombs.
 * Returns `[]` for non-ZIP buffers.
 *
 * @param buf - Raw file buffer
 * @param options - Optional entry count and decompressed byte caps
 * @returns Parsed ZIP entries (or `[]` when not a ZIP)
 * @throws {AppException} With `INVALID_INPUT` when ZIP bounds are exceeded or headers are malformed
 */
export function readZipEntries(
  buf: Buffer,
  options?: ZipReadOptions,
): ZipEntry[] {
  const hasZipMagic = isZipMagic(buf);
  const eocdOffset = locateEocd(buf);

  if (!hasZipMagic && eocdOffset === -1) {
    return [];
  }

  if (!hasZipMagic) {
    throw new AppException({
      code: ERROR_CODE.INVALID_INPUT,
      message: "Invalid or corrupted ZIP archive",
    });
  }

  const maxEntries = options?.maxEntries ?? MAX_ZIP_ENTRIES;
  const maxUncompressedBytes =
    options?.maxUncompressedBytes ?? DEFAULT_MAX_ZIP_BYTES;

  if (eocdOffset !== -1) {
    return readCentralDirectory(
      buf,
      eocdOffset,
      maxEntries,
      maxUncompressedBytes,
    );
  }

  return readLocalHeaders(buf, maxEntries, maxUncompressedBytes);
}

/**
 * Validates that a ZIP buffer (e.g. `.xlsx`, `.ods`, skill bundle) stays within
 * entry count and cumulative decompressed byte limits before handing it to a parser.
 * Non-ZIP buffers (e.g. `.csv`, `.tsv`, OLE2 `.xls`) are ignored.
 *
 * @param buf - Raw file buffer
 * @param options - Optional entry count and decompressed byte caps
 * @throws {AppException} With `INVALID_INPUT` when ZIP bounds are exceeded or headers are malformed
 */
export function assertZipBufferWithinBounds(
  buf: Buffer,
  options?: ZipReadOptions,
): void {
  readZipEntries(buf, options);
}
