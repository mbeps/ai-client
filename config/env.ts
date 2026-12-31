import { z } from "zod";
import type { Env } from "@/types/config/env";

/**
 * Builds a Zod schema for a positive integer environment variable with a fallback default.
 *
 * @param defaultValue - Value used when the env var is empty or undefined
 * @param min - Minimum allowed integer value (defaults to `1`)
 * @returns Zod schema coercing and validating the integer
 */
function positiveIntEnv(defaultValue: number, min = 1) {
  return z.preprocess(
    (v) => (v === "" || v === undefined ? defaultValue : v),
    z.coerce
      .number()
      .int("Must be an integer")
      .min(min, `Must be at least ${min}`),
  );
}

/** Maps empty strings to `undefined` so optional env vars validate cleanly. */
const emptyToUndefined = (v: unknown) => (v === "" ? undefined : v);

/**
 * Builds a Zod schema for an optional URL environment variable, treating empty strings as unset.
 */
function optionalUrlEnv() {
  return z.preprocess(emptyToUndefined, z.url().optional());
}

/**
 * Zod validation schema for client-accessible environment variables.
 * Only NEXT_PUBLIC_* variables belong here.
 *
 * @author Maruf Bepary
 */
export const clientEnvSchema = z.object({
  NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD: z
    .string()
    .default("true")
    .transform((v) => v === "true"),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  VITEST: z.string().optional(),
});

/**
 * Supported Knowledge Base RAG retrieval and ingestion strategies.
 */
export const RAG_MODES = ["hybrid", "vector", "file_read"] as const;

/**
 * Base Zod validation schema for server environment variables.
 * Extends client schema with database URL, auth secrets, API keys, and storage configuration.
 *
 * @author Maruf Bepary
 */
const baseServerEnvSchema = clientEnvSchema.extend({
  // Database
  DATABASE_URL: z.url(),

  // Auth
  BETTER_AUTH_SECRET: z.string().min(1),
  BETTER_AUTH_URL: z.url(),
  CLIENT_ID_GITHUB: z.string().optional(),
  CLIENT_SECRET_GITHUB: z.string().optional(),
  CLIENT_ID_DISCORD: z.string().optional(),
  CLIENT_SECRET_DISCORD: z.string().optional(),
  CLIENT_ID_GOOGLE: z.string().optional(),
  CLIENT_SECRET_GOOGLE: z.string().optional(),

  // AI
  EMBEDDING_BATCH_SIZE: positiveIntEnv(96, 1),
  CHAT_MAX_HISTORY_TURNS: positiveIntEnv(50, 1),
  RAG_TOP_K: positiveIntEnv(5, 1),
  TRANSFORM_TOP_K: positiveIntEnv(3, 1),
  MAX_DOCUMENT_CHARS: positiveIntEnv(500_000, 1),
  DEFAULT_CHUNK_SIZE: positiveIntEnv(1000, 1),
  DEFAULT_CHUNK_OVERLAP: positiveIntEnv(200, 0),
  CHAT_MAX_STEPS: positiveIntEnv(10, 1),
  CHAT_MAX_APPROVAL_ROUNDS: positiveIntEnv(10, 1),
  TOOL_APPROVAL_SECRET: z.preprocess(
    emptyToUndefined,
    z.string().min(1).optional(),
  ),
  RATE_LIMIT_CHAT_RPM: positiveIntEnv(20, 1),
  RATE_LIMIT_UPLOAD_RPM: positiveIntEnv(30, 1),

  // Email
  POSTMARK_SERVER_TOKEN: z.string().min(1),
  POSTMARK_FROM_EMAIL: z.email(),

  // Encryption
  ENCRYPTION_SECRET: z.string().min(1),

  // Storage
  S3_FORCE_PATH_STYLE: z
    .string()
    .default("true")
    .transform((v) => v !== "false"),
  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  MAX_STORAGE_MB: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number()
      .int("Must be an integer")
      .min(1, "Must be at least 1")
      .optional(),
  ),

  // App
  NEXT_RUNTIME: z.enum(["nodejs", "edge"]).optional(),
  LOG_LEVEL: z
    .enum(["debug", "info", "warn", "warning", "error", "fatal"])
    .default("info")
    .transform((val) => (val === "warn" ? "warning" : val)),
  ALLOW_PRIVATE_NETWORK_MCP: z
    .string()
    .default("false")
    .transform((v) => v === "true"),
  PRESIGNED_URL_EXPIRY_SECONDS: positiveIntEnv(3600, 1),

  // Inngest
  INNGEST_BASE_URL: optionalUrlEnv(),
  INNGEST_EVENT_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  INNGEST_SIGNING_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  INNGEST_DEV: z.preprocess(emptyToUndefined, z.string().optional()),
  INNGEST_SERVE_ORIGIN: optionalUrlEnv(),

  // Qdrant & RAG
  RAG_MODE: z.enum(RAG_MODES).default("hybrid"),
  QDRANT_URL: optionalUrlEnv(),
  QDRANT_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  KB_OCR_ENABLED: z
    .string()
    .default("false")
    .transform((v) => v === "true"),
  KB_OCR_PAGES_PER_BATCH: positiveIntEnv(5, 1),

  // OpenTelemetry
  OTEL_SERVICE_NAME: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default("ai-client"),
  ),
  OTEL_EXPORTER_OTLP_ENDPOINT: optionalUrlEnv(),
  OTEL_EXPORTER_OTLP_HEADERS: z.preprocess(
    emptyToUndefined,
    z.string().optional(),
  ),
  OTEL_EXPORTER_OTLP_PROTOCOL: z.preprocess(
    emptyToUndefined,
    z.enum(["http/protobuf", "http/json", "grpc"]).optional(),
  ),
  VERCEL: z.preprocess(emptyToUndefined, z.string().optional()),
});

/**
 * Zod validation schema for server environment variables with conditional Qdrant checks.
 * Requires QDRANT_URL when RAG_MODE is "hybrid" or "vector".
 *
 * @author Maruf Bepary
 */
export const serverEnvSchema = baseServerEnvSchema.superRefine((data, ctx) => {
  if (
    (data.RAG_MODE === "hybrid" || data.RAG_MODE === "vector") &&
    !data.QDRANT_URL
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["QDRANT_URL"],
      message: "QDRANT_URL is required when RAG_MODE is 'hybrid' or 'vector'",
    });
  }
  if (data.DEFAULT_CHUNK_OVERLAP >= data.DEFAULT_CHUNK_SIZE) {
    ctx.addIssue({
      code: "custom",
      path: ["DEFAULT_CHUNK_OVERLAP"],
      message: "DEFAULT_CHUNK_OVERLAP must be less than DEFAULT_CHUNK_SIZE",
    });
  }
});

/**
 * Validates environment variables according to active runtime context.
 * Pass explicit process.env keys so Next.js bundlers can inline NEXT_PUBLIC_* variables.
 *
 * @param runtimeEnv Optional explicit environment key-value map.
 * @param isServerEnv Flag indicating whether to validate server environment variables.
 * @returns Validated environment configuration object.
 */
export function validateEnv(
  runtimeEnv?: Record<string, unknown>,
  isServerEnv: boolean = typeof window === "undefined" ||
    process.env.NODE_ENV === "test",
): Env {
  const defaultEnv: Record<string, unknown> = isServerEnv
    ? {
        NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD:
          process.env.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD,
        DATABASE_URL: process.env.DATABASE_URL,
        BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
        BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
        CLIENT_ID_GITHUB: process.env.CLIENT_ID_GITHUB,
        CLIENT_SECRET_GITHUB: process.env.CLIENT_SECRET_GITHUB,
        CLIENT_ID_DISCORD: process.env.CLIENT_ID_DISCORD,
        CLIENT_SECRET_DISCORD: process.env.CLIENT_SECRET_DISCORD,
        CLIENT_ID_GOOGLE: process.env.CLIENT_ID_GOOGLE,
        CLIENT_SECRET_GOOGLE: process.env.CLIENT_SECRET_GOOGLE,
        EMBEDDING_BATCH_SIZE: process.env.EMBEDDING_BATCH_SIZE,
        CHAT_MAX_HISTORY_TURNS: process.env.CHAT_MAX_HISTORY_TURNS,
        RAG_TOP_K: process.env.RAG_TOP_K,
        TRANSFORM_TOP_K: process.env.TRANSFORM_TOP_K,
        MAX_DOCUMENT_CHARS: process.env.MAX_DOCUMENT_CHARS,
        DEFAULT_CHUNK_SIZE: process.env.DEFAULT_CHUNK_SIZE,
        DEFAULT_CHUNK_OVERLAP: process.env.DEFAULT_CHUNK_OVERLAP,
        CHAT_MAX_STEPS: process.env.CHAT_MAX_STEPS,
        CHAT_MAX_APPROVAL_ROUNDS: process.env.CHAT_MAX_APPROVAL_ROUNDS,
        TOOL_APPROVAL_SECRET: process.env.TOOL_APPROVAL_SECRET,
        RATE_LIMIT_CHAT_RPM: process.env.RATE_LIMIT_CHAT_RPM,
        RATE_LIMIT_UPLOAD_RPM: process.env.RATE_LIMIT_UPLOAD_RPM,
        POSTMARK_SERVER_TOKEN: process.env.POSTMARK_SERVER_TOKEN,
        POSTMARK_FROM_EMAIL: process.env.POSTMARK_FROM_EMAIL,
        ENCRYPTION_SECRET: process.env.ENCRYPTION_SECRET,
        S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE,
        S3_ENDPOINT: process.env.S3_ENDPOINT,
        S3_REGION: process.env.S3_REGION,
        S3_ACCESS_KEY: process.env.S3_ACCESS_KEY,
        S3_SECRET_KEY: process.env.S3_SECRET_KEY,
        S3_BUCKET: process.env.S3_BUCKET,
        MAX_STORAGE_MB: process.env.MAX_STORAGE_MB,
        NODE_ENV: process.env.NODE_ENV,
        VITEST: process.env.VITEST,
        NEXT_RUNTIME: process.env.NEXT_RUNTIME,
        LOG_LEVEL: process.env.LOG_LEVEL,
        ALLOW_PRIVATE_NETWORK_MCP: process.env.ALLOW_PRIVATE_NETWORK_MCP,
        PRESIGNED_URL_EXPIRY_SECONDS: process.env.PRESIGNED_URL_EXPIRY_SECONDS,
        INNGEST_BASE_URL: process.env.INNGEST_BASE_URL,
        INNGEST_EVENT_KEY: process.env.INNGEST_EVENT_KEY,
        INNGEST_SIGNING_KEY: process.env.INNGEST_SIGNING_KEY,
        INNGEST_DEV: process.env.INNGEST_DEV,
        INNGEST_SERVE_ORIGIN: process.env.INNGEST_SERVE_ORIGIN,
        RAG_MODE: process.env.RAG_MODE,
        QDRANT_URL: process.env.QDRANT_URL,
        QDRANT_API_KEY: process.env.QDRANT_API_KEY,
        KB_OCR_ENABLED: process.env.KB_OCR_ENABLED,
        KB_OCR_PAGES_PER_BATCH: process.env.KB_OCR_PAGES_PER_BATCH,
        OTEL_SERVICE_NAME: process.env.OTEL_SERVICE_NAME,
        OTEL_EXPORTER_OTLP_ENDPOINT: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
        OTEL_EXPORTER_OTLP_HEADERS: process.env.OTEL_EXPORTER_OTLP_HEADERS,
        OTEL_EXPORTER_OTLP_PROTOCOL: process.env.OTEL_EXPORTER_OTLP_PROTOCOL,
        VERCEL: process.env.VERCEL,
      }
    : {
        NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD:
          process.env.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD,
        NODE_ENV: process.env.NODE_ENV,
        VITEST: process.env.VITEST,
      };

  const schema = isServerEnv ? serverEnvSchema : clientEnvSchema;
  const parsed = schema.safeParse(runtimeEnv ?? defaultEnv);

  if (!parsed.success) {
    console.error(
      "❌ Invalid environment variables:",
      z.treeifyError(parsed.error),
    );
    throw new Error("Invalid environment variables");
  }

  return parsed.data as Env;
}

/**
 * Validated environment variables parsed from process.env.
 * Import this instead of accessing process.env directly to ensure type safety
 * and runtime validation.
 *
 * @example
 * import { env } from "@/config/env";
 * const dbUrl = env.DATABASE_URL;
 * @author Maruf Bepary
 */
export const env = validateEnv();
