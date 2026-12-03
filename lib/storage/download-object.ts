import { GetObjectCommand } from "@aws-sdk/client-s3";
import { S3_BUCKET, s3Client } from "@/lib/storage/s3-instance";

/**
 * Downloads a complete file object from S3 into memory.
 * Collects all chunks from the response stream into a single Buffer.
 * Used for processing attachments or preparing data for tools.
 *
 * @param key - S3 object key to download
 * @returns File data as Node.js Buffer
 * @throws {Error} When download fails, connection drops, or response body is empty
 */
export async function downloadObject(
  key: string,
  options?: { maxBytes?: number; signal?: AbortSignal },
): Promise<Buffer> {
  const response = await s3Client.send(
    new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }),
    options?.signal ? { abortSignal: options.signal } : undefined,
  );
  if (
    options?.maxBytes !== undefined &&
    response.ContentLength !== undefined &&
    response.ContentLength > options.maxBytes
  ) {
    throw new Error(
      `Object "${key}" exceeds maxBytes limit (${response.ContentLength} > ${options.maxBytes})`,
    );
  }
  const stream = response.Body;
  if (!stream) throw new Error(`Empty body for key "${key}"`);
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for await (const chunk of stream as AsyncIterable<Uint8Array>) {
    totalBytes += chunk.byteLength;
    if (options?.maxBytes !== undefined && totalBytes > options.maxBytes) {
      throw new Error(
        `Object "${key}" exceeds maxBytes limit (${totalBytes} > ${options.maxBytes})`,
      );
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
