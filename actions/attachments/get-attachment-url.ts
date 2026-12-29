"use server";

import { MAX_IMAGE_SIZE_BYTES } from "@/config/attachments";
import { requireUserAttachment } from "@/lib/attachments/attachment-auth";
import { requireSession } from "@/lib/auth/require-session";
import { defineAction } from "@/lib/factories/define-action";
import { ok } from "@/lib/result/ok";
import { downloadObject } from "@/lib/storage/download-object";
import { getPresignedUrl } from "@/lib/storage/get-presigned-url";
import type { AttachmentUrlResult } from "@/types/actions/attachments/get-attachment-url";

/**
 * Retrieves an access URL for an attachment if the user owns it.
 * For image attachments (capped at 2MB), downloads the file on the server and returns
 * a base64 data URL to prevent client-side S3 CORS, CSP port, or presigned URL expiry issues.
 * For documents and spreadsheets, generates a time-limited presigned S3 download URL.
 * Runs on server only — invoked from client to generate display and download URLs.
 *
 * @param id - UUID of the attachment to retrieve; must be owned by the authenticated user.
 * @returns Result wrapping object containing access URL (data URL for images, presigned URL for documents), attachment name, and MIME type.
 * @author Maruf Bepary
 */
export const getAttachmentUrl = defineAction(async (id: string) => {
  const session = await requireSession();
  const authorized = await requireUserAttachment(session.user.id, id);
  if (!authorized.ok) return authorized;
  const { attachment: row } = authorized.value;

  if (row.mimeType.startsWith("image/")) {
    try {
      const buffer = await downloadObject(row.key, {
        maxBytes: MAX_IMAGE_SIZE_BYTES,
      });
      const url = `data:${row.mimeType};base64,${buffer.toString("base64")}`;
      return ok<AttachmentUrlResult>({
        url,
        name: row.name,
        mimeType: row.mimeType,
      });
    } catch {
      // Image display can fall back to a presigned download.
    }
  }

  const url = await getPresignedUrl(row.key, undefined, row.name);
  return ok<AttachmentUrlResult>({
    url,
    name: row.name,
    mimeType: row.mimeType,
  });
});
