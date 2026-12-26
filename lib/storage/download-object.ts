import { GetObjectCommand } from "@aws-sdk/client-s3";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { S3_BUCKET, s3Client } from "@/lib/storage/s3-instance";

/**
 * Destroys or cancels an S3 response body stream while ignoring cleanup failures.
 *
 * @param body - Response body stream object
 */
async function cancelResponseBody(body: unknown): Promise<void> {
  if (!body || typeof body !== "object") return;
  try {
    if ("destroy" in body && typeof body.destroy === "function") {
      (body as { destroy: () => void }).destroy();
      return;
    }
    if ("cancel" in body && typeof body.cancel === "function") {
      await (body as { cancel: () => Promise<void> | void }).cancel();
    }
  } catch {
    // Ignore stream cleanup failures when rejecting oversized downloads.
  }
}

/**
 * Downloads a complete file object from S3 into memory.
 * Collects all chunks from the response stream into a single Buffer.
 * Used for processing attachments or preparing data for tools.
 *
 * @param key - S3 object key to download
 * @param options - Optional byte limit and abort signal
 * @returns File data as Node.js Buffer
 * @throws {AppException} With `FILE_TOO_LARGE` when object exceeds `options.maxBytes`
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
    await cancelResponseBody(response.Body);
    throw new AppException({
      code: ERROR_CODE.FILE_TOO_LARGE,
      message: `Object "${key}" exceeds maxBytes limit (${response.ContentLength} > ${options.maxBytes})`,
    });
  }
  const stream = response.Body;
  if (!stream) throw new Error(`Empty body for key "${key}"`);
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for await (const chunk of stream as AsyncIterable<Uint8Array>) {
    totalBytes += chunk.byteLength;
    if (options?.maxBytes !== undefined && totalBytes > options.maxBytes) {
      await cancelResponseBody(stream);
      throw new AppException({
        code: ERROR_CODE.FILE_TOO_LARGE,
        message: `Object "${key}" exceeds maxBytes limit (${totalBytes} > ${options.maxBytes})`,
      });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
