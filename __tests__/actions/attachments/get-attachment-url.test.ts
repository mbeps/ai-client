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

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "where"]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

const getPresignedUrlMock = vi.hoisted(() => vi.fn());
const downloadObjectMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/storage/get-presigned-url", () => ({
  getPresignedUrl: getPresignedUrlMock,
}));
vi.mock("@/lib/storage/download-object", () => ({
  downloadObject: downloadObjectMock,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAttachmentUrl } from "@/actions/attachments/get-attachment-url";

const VALID_UUID = "11111111-1111-4111-8111-111111111111";

describe("getAttachmentUrl action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
  });

  it("successfully retrieves presigned URL for owned attachment", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/file.txt",
        name: "file.txt",
        mimeType: "text/plain",
      },
    ]);
    getPresignedUrlMock.mockResolvedValue("https://s3.example.com/presigned");

    const result = await getAttachmentUrl(VALID_UUID);

    expect(result).toEqual({
      ok: true,
      value: {
        url: "https://s3.example.com/presigned",
        name: "file.txt",
        mimeType: "text/plain",
      },
    });
    expect(getPresignedUrlMock).toHaveBeenCalledWith(
      "attachments/user-1/file.txt",
      undefined,
      "file.txt",
    );
  });

  it("returns base64 data URL for image attachments to avoid client-side CORS/S3 issues", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/cover.png",
        name: "cover.png",
        mimeType: "image/png",
      },
    ]);
    downloadObjectMock.mockResolvedValueOnce(Buffer.from("fake-png-bytes"));

    const result = await getAttachmentUrl(VALID_UUID);

    expect(result).toEqual({
      ok: true,
      value: {
        url: `data:image/png;base64,${Buffer.from("fake-png-bytes").toString("base64")}`,
        name: "cover.png",
        mimeType: "image/png",
      },
    });
    expect(downloadObjectMock).toHaveBeenCalledWith(
      "attachments/user-1/cover.png",
      { maxBytes: 2 * 1024 * 1024 },
    );
    expect(getPresignedUrlMock).not.toHaveBeenCalled();
  });

  it("falls back to presigned URL if downloadObject fails for image attachment", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: VALID_UUID,
        userId: "user-1",
        key: "attachments/user-1/cover.png",
        name: "cover.png",
        mimeType: "image/png",
      },
    ]);
    downloadObjectMock.mockRejectedValueOnce(new Error("Storage unavailable"));
    getPresignedUrlMock.mockResolvedValueOnce("https://s3.example.com/fallback-cover.png");

    const result = await getAttachmentUrl(VALID_UUID);

    expect(result).toEqual({
      ok: true,
      value: {
        url: "https://s3.example.com/fallback-cover.png",
        name: "cover.png",
        mimeType: "image/png",
      },
    });
    expect(getPresignedUrlMock).toHaveBeenCalledWith(
      "attachments/user-1/cover.png",
      undefined,
      "cover.png",
    );
  });

  it("returns error if id is not a valid UUID", async () => {
    const res = await getAttachmentUrl("not-a-uuid");
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
  });

  it("returns 'Not Found' if attachment does not exist or user does not own it", async () => {
    chainable.where.mockResolvedValueOnce([]);

    const res = await getAttachmentUrl(VALID_UUID);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "NOT_FOUND", message: "Not Found" }),
    });
  });

  it("returns UNAUTHORIZED if session is unauthenticated", async () => {
    const { requireSession } = await import("@/lib/auth/require-session");
    const { AppException } = await import("@/lib/error/app-exception");
    const { ERROR_CODE } = await import("@/lib/error/error-code");
    vi.mocked(requireSession).mockRejectedValueOnce(
      new AppException({
        code: ERROR_CODE.UNAUTHORIZED,
        message: "Unauthorized",
      }),
    );

    const res = await getAttachmentUrl(VALID_UUID);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "UNAUTHORIZED", message: "Unauthorized" }),
    });
  });

  it("handles unexpected error and returns INTERNAL via defineAction", async () => {
    chainable.where.mockRejectedValueOnce(new Error("Unexpected DB crash"));

    const res = await getAttachmentUrl(VALID_UUID);
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INTERNAL" }),
    });
  });
});
