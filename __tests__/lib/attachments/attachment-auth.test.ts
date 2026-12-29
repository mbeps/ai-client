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

vi.mock("zod", async (importOriginal) => {
  const actual = await importOriginal<typeof import("zod")>();
  return { ...actual, z: { ...actual.z, uuid: vi.fn(actual.z.uuid) } };
});

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "where"]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  return c;
});

const mockRequireAccess = vi.hoisted(() => vi.fn());
vi.mock("@/lib/permissions/require-access", () => ({
  requireAccess: mockRequireAccess,
}));

vi.mock("@/drizzle/db", () => ({ db: chainable }));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { requireUserAttachment } from "@/lib/attachments/attachment-auth";

const VALID_UUID = "11111111-1111-4111-8111-111111111111";

describe("requireUserAttachment auth guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
  });

  it("returns attachment and userId when found and owned by user", async () => {
    const mockRow = {
      id: VALID_UUID,
      userId: "user-1",
      name: "report.pdf",
      mimeType: "application/pdf",
      size: 1024,
      key: "attachments/user-1/report.pdf",
    };
    chainable.where.mockResolvedValueOnce([mockRow]);

    const result = await requireUserAttachment("user-1", VALID_UUID);
    expect(result).toEqual({ ok: true, value: { userId: "user-1", attachment: mockRow } });
  });

  it("returns validation error when id is not a valid UUID", async () => {
    await expect(requireUserAttachment("user-1", "invalid-id")).resolves.toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
  });

  it("propagates an unexpected validator failure instead of reporting invalid input", async () => {
    const failure = new Error("UUID validator unavailable");
    vi.mocked(z.uuid).mockImplementationOnce(() => {
      throw failure;
    });

    await expect(requireUserAttachment("user-1", VALID_UUID)).rejects.toBe(failure);
    expect(chainable.select).not.toHaveBeenCalled();
  });

  it("masks a database failure while checking attachment access", async () => {
    chainable.where.mockRejectedValueOnce(new Error("Database unavailable"));

    const result = await requireUserAttachment("user-1", VALID_UUID);

    expect(result).toMatchObject({
      ok: false,
      error: { code: "INTERNAL", ref: expect.stringMatching(/^[a-f0-9]{8}$/) },
    });
    expect(JSON.stringify(result)).not.toContain("Database unavailable");
    expect(mockRequireAccess).not.toHaveBeenCalled();
  });

  it("returns 'Not Found' when attachment does not exist or belongs to another user", async () => {
    chainable.where.mockResolvedValueOnce([]);

    await expect(requireUserAttachment("user-1", VALID_UUID)).resolves.toEqual({ ok: false, error: { code: "NOT_FOUND", message: "Not Found" } });
  });

  it("allows a non-uploader when they have read access to the attachment's chat", async () => {
    const mockRow = {
      id: VALID_UUID,
      userId: "user-other",
      messageId: "msg-1",
      name: "shared.pdf",
      mimeType: "application/pdf",
      size: 512,
      key: "attachments/user-other/shared.pdf",
    };
    chainable.where
      .mockResolvedValueOnce([mockRow])
      .mockResolvedValueOnce([{ chatId: "chat-shared" }]);
    mockRequireAccess.mockResolvedValueOnce({
      ok: true,
      value: { role: "viewer", ownerId: "user-other" },
    });

    const result = await requireUserAttachment("user-1", VALID_UUID);
    expect(result).toEqual({ ok: true, value: { userId: "user-1", attachment: mockRow } });
    expect(mockRequireAccess).toHaveBeenCalledWith(
      "user-1",
      "chat",
      "chat-shared",
      "read",
    );
  });

  it("returns 'Not Found' for a non-uploader when attachment has no messageId", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: VALID_UUID, userId: "user-other", messageId: null },
    ]);

    await expect(requireUserAttachment("user-1", VALID_UUID)).resolves.toEqual({ ok: false, error: { code: "NOT_FOUND", message: "Not Found" } });
  });

  it("returns 'Not Found' for a non-uploader when parent message is missing", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: VALID_UUID, userId: "user-other", messageId: "msg-missing" },
      ])
      .mockResolvedValueOnce([]);

    await expect(requireUserAttachment("user-1", VALID_UUID)).resolves.toEqual({ ok: false, error: { code: "NOT_FOUND", message: "Not Found" } });
  });

  it("returns 'Not Found' for a non-uploader without read access to the chat", async () => {
    chainable.where
      .mockResolvedValueOnce([
        { id: VALID_UUID, userId: "user-other", messageId: "msg-1" },
      ])
      .mockResolvedValueOnce([{ chatId: "chat-private" }]);
    mockRequireAccess.mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Not Found" },
    });

    await expect(requireUserAttachment("user-1", VALID_UUID)).resolves.toEqual({ ok: false, error: { code: "NOT_FOUND", message: "Not Found" } });
  });
});

