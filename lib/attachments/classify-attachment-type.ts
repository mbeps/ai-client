import { isSpreadsheet } from "@/lib/attachments/is-spreadsheet";
import type { Attachment } from "@/types/attachment/attachment";

/**
 * Classifies an attachment into `"spreadsheet"`, `"image"`, or `"document"`.
 * Checks spreadsheet extension/MIME first so `.csv` files with `text/plain`
 * are classified as spreadsheets.
 *
 * @param name - Attachment filename
 * @param mimeType - Attachment MIME type
 * @returns Classified attachment category
 * @author Maruf Bepary
 */
export function classifyAttachmentType(
  name: string,
  mimeType: string,
): Attachment["type"] {
  if (isSpreadsheet(name, mimeType)) {
    return "spreadsheet";
  }
  if (mimeType.startsWith("image/")) {
    return "image";
  }
  return "document";
}
