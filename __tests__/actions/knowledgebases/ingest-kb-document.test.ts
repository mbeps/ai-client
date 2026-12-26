// ── env must be mocked before any module that reads it ──────────────────────
vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    S3_ENDPOINT: "http://localhost:9000",
    S3_REGION: "us-east-1",
    S3_ACCESS_KEY: "test",
    S3_SECRET_KEY: "test",
    S3_BUCKET: "test-bucket",
    POSTMARK_SERVER_TOKEN: "test-token",
    POSTMARK_FROM_EMAIL: "noreply@example.com",
    NODE_ENV: "test",
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue({}) }));

// Drizzle awaits terminate at `.where(...)` for selects — seed that, not a fake `then`.
const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of [
    "select",
    "from",
    "insert",
    "values",
    "update",
    "set",
    "delete",
  ]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  c.where = vi.fn();
  c.returning = vi.fn();
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));
const mockRequireAccess = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    ok: true,
    value: { role: "owner", ownerId: "user-1" },
  }),
);
vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { ingestKbDocument } from "@/actions/knowledgebases/ingest-kb-document";
import { inngest } from "@/lib/inngest/client";

describe("ingestKbDocument action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Ownership check finds the document with its kbId and snapshot fields.
    chainable.where.mockResolvedValue([
      {
        id: "00000000-0000-4000-8000-000000000001",
        kbId: "kb-123",
        status: "pending",
        statusMessage: null,
        ingestSteps: { uploading: { status: "completed" } },
      },
    ]);
  });

  it("validates UUID format and rejects invalid IDs", async () => {
    const result = await ingestKbDocument("not-a-uuid");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_INPUT");
    }
  });

  it("returns error if document is not found or not owned by user", async () => {
    chainable.where.mockResolvedValueOnce([]);

    const result = await ingestKbDocument(
      "00000000-0000-4000-8000-000000000001",
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("NOT_FOUND");
    }
  });

  it("updates status to processing and dispatches Inngest event", async () => {
    const result = await ingestKbDocument(
      "00000000-0000-4000-8000-000000000001",
    );

    expect(result).toEqual({ ok: true, value: undefined });
    expect(chainable.set).toHaveBeenCalledWith({
      status: "processing",
      statusMessage: null,
      ingestSteps: {
        uploading: { status: "completed" },
        extracting: { status: "loading" },
        embedding: { status: "pending" },
        metadata: { status: "pending" },
        relations: { status: "pending" },
      },
    });
    expect(inngest.send).toHaveBeenCalledWith({
      name: "knowledgebase/document.ingest",
      data: {
        documentId: "00000000-0000-4000-8000-000000000001",
        userId: "user-1",
        kbId: "kb-123",
      },
    });
  });

  it("handles unexpected errors correctly", async () => {
    chainable.update.mockImplementationOnce(() => {
      throw new Error("Database offline");
    });

    const result = await ingestKbDocument(
      "00000000-0000-4000-8000-000000000001",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INTERNAL");
    }
  });

  it("handles non-Error thrown gracefully", async () => {
    chainable.update.mockImplementationOnce(() => {
      throw "non-error-string";
    });

    const result = await ingestKbDocument(
      "00000000-0000-4000-8000-000000000001",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INTERNAL");
    }
  });

  it("restores snapshotted status, statusMessage, and ingestSteps when inngest.send fails", async () => {
    const snapshotSteps = {
      uploading: { status: "completed" },
      extracting: { status: "failed", error: "Prev err" },
    };
    chainable.where
      .mockResolvedValueOnce([
        {
          id: "00000000-0000-4000-8000-000000000001",
          kbId: "kb-123",
          status: "failed",
          statusMessage: "Prev err",
          ingestSteps: snapshotSteps,
        },
      ])
      .mockResolvedValue(undefined);
    vi.mocked(inngest.send).mockRejectedValueOnce(new Error("Inngest down"));

    const result = await ingestKbDocument(
      "00000000-0000-4000-8000-000000000001",
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INTERNAL");
    }
    expect(chainable.set).toHaveBeenLastCalledWith({
      status: "failed",
      statusMessage: "Prev err",
      ingestSteps: snapshotSteps,
      updatedAt: expect.any(Date),
    });
  });

  it("returns access error when caller lacks update access on the KB", async () => {
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "FORBIDDEN", message: "Forbidden" },
    });

    const result = await ingestKbDocument(
      "00000000-0000-4000-8000-000000000001",
    );
    expect(result).toEqual({
      ok: false,
      error: { code: "FORBIDDEN", message: "Forbidden" },
    });
  });

  it("enforces RATE_LIMIT when checkRateLimit denies", async () => {
    const rateLimit = await import("@/lib/rate-limit");
    const spy = vi
      .spyOn(rateLimit, "checkRateLimit")
      .mockReturnValueOnce({ allowed: false, retryAfterSeconds: 15 });
    const result = await ingestKbDocument(
      "00000000-0000-4000-8000-000000000001",
    );
    spy.mockRestore();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("RATE_LIMIT");
  });
});
