import { S3Client } from "@aws-sdk/client-s3";
import { env } from "@/config/env";

const globalForS3 = globalThis as typeof globalThis & {
  __aiClientS3?: S3Client;
};

/**
 * Constructs a configured AWS S3 client using validated environment settings.
 *
 * @returns New `S3Client` instance
 */
function createS3Client(): S3Client {
  return new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY,
      secretAccessKey: env.S3_SECRET_KEY,
    },
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    requestHandler: {
      connectionTimeout: 10_000,
      requestTimeout: 30_000,
    },
  });
}

/**
 * Returns the S3 client, reusing a `globalThis` singleton in local dev to avoid HMR leaks.
 *
 * @returns Active `S3Client` instance
 */
function getS3Client(): S3Client {
  if (env.NODE_ENV !== "production" && env.NODE_ENV !== "test" && !env.VITEST) {
    if (!globalForS3.__aiClientS3) {
      globalForS3.__aiClientS3 = createS3Client();
    }
    return globalForS3.__aiClientS3;
  }
  return createS3Client();
}

/**
 * AWS S3 client configured with MinIO/RustFS or S3 endpoint, region, and credentials.
 * Cached on `globalThis.__aiClientS3` during local development to prevent HMR socket leaks.
 *
 * @see {@link env.ts} for S3_ENDPOINT, S3_REGION, S3_ACCESS_KEY, S3_SECRET_KEY
 */
export const s3Client = getS3Client();

/**
 * S3 bucket name for all file storage, configured from environment.
 */
export const S3_BUCKET = env.S3_BUCKET;
