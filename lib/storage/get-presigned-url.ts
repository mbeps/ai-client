import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "@/config/env";
import { S3_BUCKET, s3Client } from "@/lib/storage/s3-instance";

const INLINE_ACTIVE_EXT_RE = /\.(html?|xhtml|svg)$/i;

/**
 * Builds an RFC 6266 `attachment` Content-Disposition header value for a filename.
 *
 * @param filename - Optional download filename
 * @returns Safe Content-Disposition header string
 */
function buildContentDisposition(filename?: string): string {
  if (!filename) return "attachment";
  const asciiFallback = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * Generates a time-limited presigned URL for downloading an S3 object.
 * Forces attachment disposition (RFC 6266) and neutralizes active HTML/SVG content types.
 */
export async function getPresignedUrl(
  key: string,
  expiresIn?: number,
  filename?: string,
) {
  const expiry = expiresIn ?? env.PRESIGNED_URL_EXPIRY_SECONDS ?? 3600;
  const isActiveMarkup =
    INLINE_ACTIVE_EXT_RE.test(key) ||
    (filename !== undefined && INLINE_ACTIVE_EXT_RE.test(filename));

  return getSignedUrl(
    s3Client,
    new GetObjectCommand({
      Bucket: S3_BUCKET,
      Key: key,
      ResponseContentDisposition: buildContentDisposition(filename),
      ResponseContentType: isActiveMarkup
        ? "application/octet-stream"
        : undefined,
    }),
    { expiresIn: expiry },
  );
}
