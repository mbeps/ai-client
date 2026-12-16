import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getLogger } from "@/lib/logger";
import { S3_BUCKET, s3Client } from "@/lib/storage/s3-instance";

const log = getLogger(["app", "storage", "s3"]);

/**
 * Deletes a single object from S3 storage.
 * Used when removing individual attachment files on message deletion.
 *
 * @param key - S3 object key to delete
 * @throws {Error} When deletion fails (network, credentials, bucket permissions)
 */
export async function deleteObject(key: string) {
  log.debug("Deleting S3 object (key: {key})", { key });
  await s3Client.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: key }));
}

/**
 * Deletes multiple S3 objects in bounded concurrent chunks using `deleteObject`
 * (avoiding `DeleteObjectsCommand` due to RustFS checksum incompatibility).
 * Logs individual failures without aborting remaining deletes.
 *
 * @param keys - S3 object keys to delete
 * @param concurrency - Maximum concurrent `deleteObject` calls per batch (defaults to 10)
 */
export async function deleteObjects(
  keys: readonly string[],
  concurrency = 10,
): Promise<void> {
  if (keys.length === 0) return;

  const chunkSize = Math.max(1, Math.floor(concurrency));
  for (let i = 0; i < keys.length; i += chunkSize) {
    const chunk = keys.slice(i, i + chunkSize);
    const results = await Promise.allSettled(
      chunk.map((key) => deleteObject(key)),
    );
    for (let j = 0; j < results.length; j++) {
      const result = results[j];
      if (result.status === "rejected") {
        log.error("Failed to delete S3 object (key: {key}): {error}", {
          key: chunk[j],
          error:
            result.reason instanceof Error
              ? result.reason.message
              : String(result.reason),
        });
      }
    }
  }
}
