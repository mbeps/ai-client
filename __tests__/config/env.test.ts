import { afterEach, describe, expect, it, vi } from "vitest";
import { clientEnvSchema, env, serverEnvSchema, validateEnv } from "@/config/env";

const baseRequiredServerEnv = {
  DATABASE_URL: "postgres://user:pass@localhost:5432/db",
  BETTER_AUTH_SECRET: "secret",
  BETTER_AUTH_URL: "http://localhost:3000",
  POSTMARK_SERVER_TOKEN: "token",
  POSTMARK_FROM_EMAIL: "from@example.com",
  ENCRYPTION_SECRET: "secret",
  S3_ENDPOINT: "http://localhost:9000",
  S3_REGION: "us-east-1",
  S3_ACCESS_KEY: "key",
  S3_SECRET_KEY: "secret",
  S3_BUCKET: "bucket",
  QDRANT_URL: "http://localhost:6333",
};

const newVars = [
  "EMBEDDING_BATCH_SIZE",
  "CHAT_MAX_HISTORY_TURNS",
  "RAG_TOP_K",
  "TRANSFORM_TOP_K",
  "MAX_DOCUMENT_CHARS",
  "DEFAULT_CHUNK_SIZE",
  "DEFAULT_CHUNK_OVERLAP",
  "CHAT_MAX_STEPS",
  "CHAT_MAX_APPROVAL_ROUNDS",
  "S3_FORCE_PATH_STYLE",
  "RATE_LIMIT_CHAT_RPM",
  "RATE_LIMIT_UPLOAD_RPM",
] as const;

const expectedDefaults: Record<(typeof newVars)[number], number | boolean> = {
  EMBEDDING_BATCH_SIZE: 96,
  CHAT_MAX_HISTORY_TURNS: 50,
  RAG_TOP_K: 5,
  TRANSFORM_TOP_K: 3,
  MAX_DOCUMENT_CHARS: 500000,
  DEFAULT_CHUNK_SIZE: 1000,
  DEFAULT_CHUNK_OVERLAP: 200,
  CHAT_MAX_STEPS: 10,
  CHAT_MAX_APPROVAL_ROUNDS: 10,
  S3_FORCE_PATH_STYLE: true,
  RATE_LIMIT_CHAT_RPM: 20,
  RATE_LIMIT_UPLOAD_RPM: 30,
};

describe("env configuration and validation", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  describe("server env validation", () => {
    it("normalizes warn to warning", () => {
      expect(validateEnv({ ...baseRequiredServerEnv, LOG_LEVEL: "warn" }, true).LOG_LEVEL).toBe("warning");
    });

    it("selects client validation by default in a production browser", () => {
      vi.stubGlobal("window", {});
      vi.stubEnv("NODE_ENV", "production");
      expect(validateEnv({ NODE_ENV: "production" }).NODE_ENV).toBe("production");
    });
    it("parses defaults when optional tunables are absent", () => {
      const parsed = validateEnv(baseRequiredServerEnv, true);
      for (const name of newVars) {
        expect(parsed[name]).toBe(expectedDefaults[name]);
      }
    });

    it("parses numeric strings to numbers", () => {
      const parsed = validateEnv(
        {
          ...baseRequiredServerEnv,
          EMBEDDING_BATCH_SIZE: "64",
          CHAT_MAX_APPROVAL_ROUNDS: "5",
        },
        true,
      );
      expect(parsed.EMBEDDING_BATCH_SIZE).toBe(64);
      expect(parsed.CHAT_MAX_APPROVAL_ROUNDS).toBe(5);
    });

    it("rejects non-positive CHAT_MAX_APPROVAL_ROUNDS, NaN ints, and invalid chunk overlap", () => {
      expect(() =>
        validateEnv(
          {
            ...baseRequiredServerEnv,
            CHAT_MAX_APPROVAL_ROUNDS: "0",
          },
          true,
        ),
      ).toThrow("Invalid environment variables");

      expect(() =>
        validateEnv(
          {
            ...baseRequiredServerEnv,
            RATE_LIMIT_CHAT_RPM: "abc",
          },
          true,
        ),
      ).toThrow("Invalid environment variables");

      expect(() =>
        validateEnv(
          {
            ...baseRequiredServerEnv,
            DEFAULT_CHUNK_SIZE: "500",
            DEFAULT_CHUNK_OVERLAP: "500",
          },
          true,
        ),
      ).toThrow("Invalid environment variables");
    });

    it("preserves TOOL_APPROVAL_SECRET when provided and leaves it undefined when omitted", () => {
      const withoutSecret = validateEnv(baseRequiredServerEnv, true);
      expect(withoutSecret.TOOL_APPROVAL_SECRET).toBeUndefined();

      const withSecret = validateEnv(
        {
          ...baseRequiredServerEnv,
          TOOL_APPROVAL_SECRET: "approval-secret-key",
        },
        true,
      );
      expect(withSecret.TOOL_APPROVAL_SECRET).toBe("approval-secret-key");
    });

    it("parses S3_FORCE_PATH_STYLE=false to boolean false", () => {
      const parsed = validateEnv(
        {
          ...baseRequiredServerEnv,
          S3_FORCE_PATH_STYLE: "false",
        },
        true,
      );
      expect(parsed.S3_FORCE_PATH_STYLE).toBe(false);
    });

    describe("MAX_STORAGE_MB validation", () => {
      it("leaves MAX_STORAGE_MB undefined when unset or empty string", () => {
        expect(validateEnv(baseRequiredServerEnv, true).MAX_STORAGE_MB).toBeUndefined();
        expect(
          validateEnv({ ...baseRequiredServerEnv, MAX_STORAGE_MB: "" }, true)
            .MAX_STORAGE_MB,
        ).toBeUndefined();
      });

      it("parses valid positive integer strings for MAX_STORAGE_MB", () => {
        expect(
          validateEnv({ ...baseRequiredServerEnv, MAX_STORAGE_MB: "512" }, true)
            .MAX_STORAGE_MB,
        ).toBe(512);
        expect(
          validateEnv({ ...baseRequiredServerEnv, MAX_STORAGE_MB: 1 }, true)
            .MAX_STORAGE_MB,
        ).toBe(1);
      });

      it.each(["0", "-5", "1.5", "abc"])(
        "rejects invalid MAX_STORAGE_MB=%s",
        (value) => {
          expect(() =>
            validateEnv(
              { ...baseRequiredServerEnv, MAX_STORAGE_MB: value },
              true,
            ),
          ).toThrow("Invalid environment variables");
        },
      );
    });

    it("parses INNGEST_SERVE_ORIGIN when provided", () => {
      const parsed = validateEnv(
        {
          ...baseRequiredServerEnv,
          INNGEST_SERVE_ORIGIN: "http://host.docker.internal:3000",
        },
        true,
      );
      expect(parsed.INNGEST_SERVE_ORIGIN).toBe("http://host.docker.internal:3000");
    });

    it("parses NEXT_RUNTIME and VITEST when provided on server", () => {
      const parsed = validateEnv(
        {
          ...baseRequiredServerEnv,
          NEXT_RUNTIME: "nodejs",
          VITEST: "true",
        },
        true,
      );
      expect(parsed.NEXT_RUNTIME).toBe("nodejs");
      expect(parsed.VITEST).toBe("true");
    });

    it("throws error when critical server variables are missing", () => {
      expect(() =>
        validateEnv(
          {
            ...baseRequiredServerEnv,
            DATABASE_URL: "not-a-valid-url",
          },
          true,
        ),
      ).toThrow("Invalid environment variables");
    });

    describe("RAG_MODE and Qdrant configuration", () => {
      it("defaults RAG_MODE to hybrid when omitted", () => {
        const parsed = validateEnv(baseRequiredServerEnv, true);
        expect(parsed.RAG_MODE).toBe("hybrid");
      });

      it.each(["hybrid", "vector", "file_read"] as const)(
        "accepts valid RAG_MODE=%s",
        (mode) => {
          const parsed = validateEnv(
            { ...baseRequiredServerEnv, RAG_MODE: mode },
            true,
          );
          expect(parsed.RAG_MODE).toBe(mode);
        },
      );

      it("rejects invalid RAG_MODE values", () => {
        expect(() =>
          validateEnv(
            { ...baseRequiredServerEnv, RAG_MODE: "invalid_mode" },
            true,
          ),
        ).toThrow("Invalid environment variables");
      });

      it("requires QDRANT_URL when RAG_MODE is omitted (defaults to hybrid)", () => {
        const { QDRANT_URL: _, ...withoutQdrant } = baseRequiredServerEnv;
        expect(() => validateEnv(withoutQdrant, true)).toThrow(
          "Invalid environment variables",
        );
      });

      it("requires QDRANT_URL when RAG_MODE is hybrid or vector (missing or empty)", () => {
        const { QDRANT_URL: _, ...withoutQdrant } = baseRequiredServerEnv;
        for (const mode of ["hybrid", "vector"] as const) {
          expect(() =>
            validateEnv({ ...withoutQdrant, RAG_MODE: mode }, true),
          ).toThrow("Invalid environment variables");
          expect(() =>
            validateEnv(
              { ...withoutQdrant, RAG_MODE: mode, QDRANT_URL: "" },
              true,
            ),
          ).toThrow("Invalid environment variables");
        }
      });

      it("allows QDRANT_URL and QDRANT_API_KEY to be omitted or empty when RAG_MODE is file_read", () => {
        const { QDRANT_URL: _, ...withoutQdrant } = baseRequiredServerEnv;
        const parsedUnset = validateEnv(
          { ...withoutQdrant, RAG_MODE: "file_read" },
          true,
        );
        expect(parsedUnset.RAG_MODE).toBe("file_read");
        expect(parsedUnset.QDRANT_URL).toBeUndefined();
        expect(parsedUnset.QDRANT_API_KEY).toBeUndefined();

        const parsedEmpty = validateEnv(
          {
            ...withoutQdrant,
            RAG_MODE: "file_read",
            QDRANT_URL: "",
            QDRANT_API_KEY: "",
          },
          true,
        );
        expect(parsedEmpty.QDRANT_URL).toBeUndefined();
        expect(parsedEmpty.QDRANT_API_KEY).toBeUndefined();
      });

      it("preserves QDRANT_API_KEY when provided", () => {
        const parsed = validateEnv(
          { ...baseRequiredServerEnv, QDRANT_API_KEY: "qdrant-secret" },
          true,
        );
        expect(parsed.QDRANT_API_KEY).toBe("qdrant-secret");
      });
    });

    describe("OpenTelemetry configuration", () => {
      it("defaults OTEL_SERVICE_NAME to ai-client and leaves optional fields undefined", () => {
        const parsed = validateEnv(baseRequiredServerEnv, true);
        expect(parsed.OTEL_SERVICE_NAME).toBe("ai-client");
        expect(parsed.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
        expect(parsed.OTEL_EXPORTER_OTLP_HEADERS).toBeUndefined();
        expect(parsed.OTEL_EXPORTER_OTLP_PROTOCOL).toBeUndefined();
        expect(parsed.VERCEL).toBeUndefined();
      });

      it("treats empty strings as unset for optional OTel vars", () => {
        const parsed = validateEnv(
          {
            ...baseRequiredServerEnv,
            OTEL_SERVICE_NAME: "",
            OTEL_EXPORTER_OTLP_ENDPOINT: "",
            OTEL_EXPORTER_OTLP_HEADERS: "",
            OTEL_EXPORTER_OTLP_PROTOCOL: "",
            VERCEL: "",
          },
          true,
        );
        expect(parsed.OTEL_SERVICE_NAME).toBe("ai-client");
        expect(parsed.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
        expect(parsed.OTEL_EXPORTER_OTLP_HEADERS).toBeUndefined();
        expect(parsed.OTEL_EXPORTER_OTLP_PROTOCOL).toBeUndefined();
        expect(parsed.VERCEL).toBeUndefined();
      });

      it.each(["http/protobuf", "http/json", "grpc"] as const)(
        "accepts valid OTEL_EXPORTER_OTLP_PROTOCOL=%s",
        (protocol) => {
          const parsed = validateEnv(
            {
              ...baseRequiredServerEnv,
              OTEL_EXPORTER_OTLP_ENDPOINT: "http://localhost:4318",
              OTEL_EXPORTER_OTLP_HEADERS: "authorization=Bearer token",
              OTEL_EXPORTER_OTLP_PROTOCOL: protocol,
              VERCEL: "1",
            },
            true,
          );
          expect(parsed.OTEL_EXPORTER_OTLP_ENDPOINT).toBe("http://localhost:4318");
          expect(parsed.OTEL_EXPORTER_OTLP_HEADERS).toBe("authorization=Bearer token");
          expect(parsed.OTEL_EXPORTER_OTLP_PROTOCOL).toBe(protocol);
          expect(parsed.VERCEL).toBe("1");
        },
      );

      it("rejects invalid OTEL_EXPORTER_OTLP_ENDPOINT URL and invalid protocol", () => {
        expect(() =>
          validateEnv(
            { ...baseRequiredServerEnv, OTEL_EXPORTER_OTLP_ENDPOINT: "not-a-url" },
            true,
          ),
        ).toThrow("Invalid environment variables");

        expect(() =>
          validateEnv(
            { ...baseRequiredServerEnv, OTEL_EXPORTER_OTLP_PROTOCOL: "xml" },
            true,
          ),
        ).toThrow("Invalid environment variables");
      });
    });
  });

  describe("client env validation", () => {
    it("validates client variables with defaults when isServerEnv is false", () => {
      const parsed = validateEnv({}, false);
      expect(parsed.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD).toBe(true);
      expect(parsed.NODE_ENV).toBe("development");
      expect(parsed.VITEST).toBeUndefined();
    });

    it("parses client NODE_ENV and VITEST when provided", () => {
      const parsed = validateEnv(
        { NODE_ENV: "production", VITEST: "true" },
        false,
      );
      expect(parsed.NODE_ENV).toBe("production");
      expect(parsed.VITEST).toBe("true");
    });

    it("parses NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD=false correctly", () => {
      const parsed = validateEnv(
        { NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD: "false" },
        false,
      );
      expect(parsed.NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD).toBe(false);
    });
  });

  describe("schemas and singleton", () => {
    it("exports valid schemas and singleton instance", () => {
      expect(clientEnvSchema).toBeDefined();
      expect(serverEnvSchema).toBeDefined();
      expect(env).toBeDefined();
    });
  });
});

