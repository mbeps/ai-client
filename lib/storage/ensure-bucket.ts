import { CreateBucketCommand, HeadBucketCommand } from "@aws-sdk/client-s3";
import { S3_BUCKET, s3Client } from "@/lib/storage/s3-instance";

// ponytail: process-scoped cache; upgrade to distributed lock if multi-instance
let bucketVerified = false;
let pendingEnsure: Promise<void> | null = null;

/**
 * Checks whether an S3 error indicates that the bucket already exists (HTTP 409).
 *
 * @param err - Caught SDK error
 * @returns `true` if the error represents an existing bucket
 */
function isBucketAlreadyExistsError(err: unknown): boolean {
  const error = err as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    error?.$metadata?.httpStatusCode === 409 ||
    error?.name === "BucketAlreadyOwnedByYou" ||
    error?.name === "BucketAlreadyExists"
  );
}

/**
 * Verifies S3 bucket exists, creating it if not found.
 * Deduplicates concurrent cold-start calls and treats HTTP 409 bucket-exists races as success.
 */
export async function ensureBucket(): Promise<void> {
  if (bucketVerified) return;
  if (pendingEnsure) return pendingEnsure;

  pendingEnsure = (async () => {
    try {
      await s3Client.send(new HeadBucketCommand({ Bucket: S3_BUCKET }));
    } catch (err: unknown) {
      const error = err as {
        name?: string;
        $metadata?: { httpStatusCode?: number };
      };
      if (
        error?.name === "NotFound" ||
        error?.$metadata?.httpStatusCode === 404
      ) {
        try {
          await s3Client.send(new CreateBucketCommand({ Bucket: S3_BUCKET }));
        } catch (createErr: unknown) {
          if (!isBucketAlreadyExistsError(createErr)) {
            throw createErr;
          }
        }
      } else {
        throw err;
      }
    }
    bucketVerified = true;
  })().finally(() => {
    pendingEnsure = null;
  });

  return pendingEnsure;
}
