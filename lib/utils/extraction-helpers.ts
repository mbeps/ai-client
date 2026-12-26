import { extractText } from "unpdf";
import { MAX_DOCUMENT_CHARS } from "@/config/attachments";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "utils", "extraction"]);

/**
 * Decodes a bounded prefix of a text buffer as UTF-16LE, UTF-16BE, or UTF-8 based on BOM.
 *
 * @param buffer - Raw file bytes
 * @param maxChars - Maximum character budget to decode
 * @param fatal - Whether invalid byte sequences should throw
 * @returns Decoded text string
 */
function decodeTextBuffer(
  buffer: Uint8Array,
  maxChars: number,
  fatal = false,
): string {
  const maxBytes = maxChars * 4;
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder("utf-16le", { fatal }).decode(
      buffer.subarray(2, 2 + maxBytes),
    );
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder("utf-16be", { fatal }).decode(
      buffer.subarray(2, 2 + maxBytes),
    );
  }
  return new TextDecoder("utf-8", { fatal }).decode(
    buffer.subarray(0, maxBytes),
  );
}

/**
 * Unifies PDF and text extraction logic.
 * Merges unpdf usage and handles plain text/JSON/XML extraction.
 *
 * @param input - Buffer, Uint8Array or File to extract text from
 * @param mimeType - MIME type of the document
 * @param limit - Maximum characters to extract (default: 50,000)
 * @returns Extracted text string
 */
export async function extractDocumentContent(
  input: Buffer | Uint8Array | File,
  mimeType: string,
  limit: number = MAX_DOCUMENT_CHARS,
): Promise<string> {
  const effectiveLimit =
    Number.isFinite(limit) && limit > 0 ? limit : MAX_DOCUMENT_CHARS;
  const buffer =
    input instanceof File
      ? new Uint8Array(
          await (mimeType === "application/pdf"
            ? input
            : input.slice(0, effectiveLimit * 4 + 4)
          ).arrayBuffer(),
        )
      : input;

  if (mimeType === "application/pdf") {
    try {
      const { text } = await extractText(buffer, { mergePages: true });
      return text.replaceAll("\u0000", "").slice(0, effectiveLimit);
    } catch (error) {
      log.error("Error extracting PDF content: {error}", {
        error: error instanceof Error ? error.message : String(error),
      });
      throw new Error("Failed to extract text from PDF");
    }
  }

  if (
    mimeType.startsWith("text/") ||
    mimeType === "application/json" ||
    mimeType === "application/xml"
  ) {
    const text = decodeTextBuffer(buffer, effectiveLimit);
    return text.replaceAll("\u0000", "").slice(0, effectiveLimit);
  }

  // Fallback for unknown types if it's valid UTF-8/UTF-16 text
  try {
    const text = decodeTextBuffer(buffer, effectiveLimit, true);
    return text.replaceAll("\u0000", "").slice(0, effectiveLimit);
  } catch (_error) {
    throw new Error(`Unsupported or unreadable MIME type: ${mimeType}`);
  }
}
