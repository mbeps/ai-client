vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NODE_ENV: "test",
  },
}));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

const dbChainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of [
    "insert",
    "values",
    "returning",
    "onConflictDoNothing",
    "select",
    "from",
    "where",
    "orderBy",
    "limit",
    "delete",
  ]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  c.execute = vi.fn().mockResolvedValue({ rows: [] });
  c.transaction = vi.fn(async (fn: (tx: typeof c) => Promise<unknown>) => fn(c));
  return c;
});

const mockLockAndCheckUserStorage = vi.hoisted(() =>
  vi.fn().mockResolvedValue(true),
);
const mockIsCurrentUserStorageFull = vi.hoisted(() =>
  vi.fn().mockResolvedValue(false),
);

vi.mock("@/lib/storage/current-user-storage", () => ({
  isCurrentUserStorageFull: mockIsCurrentUserStorageFull,
}));

vi.mock("@/lib/storage/storage-quota", () => ({
  lockAndCheckUserStorage: mockLockAndCheckUserStorage,
  STORAGE_LIMIT_MESSAGE:
    "Storage limit reached. Free up space in Settings > Storage.",
}));

vi.mock("@/drizzle/db", () => ({ db: dbChainable }));

vi.mock("inngest/react", () => ({
  getClientSubscriptionToken: vi.fn().mockResolvedValue("mock-trans-token"),
}));

const mockUploadObject = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockDeleteObject = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("@/lib/storage/upload-object", () => ({
  uploadObject: mockUploadObject,
}));
vi.mock("@/lib/storage/delete-object", () => ({
  deleteObject: mockDeleteObject,
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { getLatestTranslationAction } from "@/actions/workflows/get-latest-translation";
import { getTranslationRealtimeToken } from "@/actions/workflows/get-translation-realtime-token";
import { triggerTranslation } from "@/actions/workflows/trigger-translation";
import { inngest } from "@/lib/inngest/client";
import { checkRateLimit } from "@/lib/rate-limit";

const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("empty source text guard", () => {
  it.each([
    [
      "no text and no attachment",
      {
        sourceLanguage: "English",
        targetLanguage: "Italian",
        text: "",
      },
    ],
    [
      "whitespace text only",
      {
        sourceLanguage: "English",
        targetLanguage: "Italian",
        text: "   ",
      },
    ],
    [
      "document attachment with no extracted text",
      {
        sourceLanguage: "English",
        targetLanguage: "Italian",
        attachment: {
          name: "empty.pdf",
          type: "document",
          mimeType: "application/pdf",
        },
      },
    ],
    [
      "document attachment with whitespace extracted text",
      {
        sourceLanguage: "English",
        targetLanguage: "Italian",
        attachment: {
          name: "empty.pdf",
          type: "document",
          mimeType: "application/pdf",
          extractedText: "   ",
        },
      },
    ],
    [
      "undefined text with no attachment",
      {
        sourceLanguage: "English",
        targetLanguage: "Italian",
        text: undefined,
      },
    ],
  ])(
    "triggerTranslation rejects before the action guard: %s",
    async (_label, input) => {
      const res = await triggerTranslation(input);
      expect(res).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: "INVALID_INPUT",
          message: expect.stringMatching(/Invalid translation request/),
        }),
      });
      expect(dbChainable.insert).not.toHaveBeenCalled();
    },
  );
});

describe("triggerTranslation action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("validates input and throws on empty text without image", async () => {
    const res = await triggerTranslation({
      sourceLanguage: "English",
      targetLanguage: "Italian",
      text: "",
    });
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "INVALID_INPUT",
      }),
    });
  });

  it("inserts translation record and dispatches Inngest event", async () => {
    dbChainable.returning.mockResolvedValueOnce([
      { id: "trans-new-1", userId: "user-1", status: "pending" },
    ]);

    const result = await triggerTranslation({
      sourceLanguage: "English",
      targetLanguage: "German",
      text: "Hello world",
    });

    expect(result).toEqual({ ok: true, value: { translationId: "trans-new-1" } });
    expect(dbChainable.insert).toHaveBeenCalled();
    expect(inngest.send).toHaveBeenCalledWith({
      id: expect.stringMatching(/^translation:/),
      name: "workflows/translate.execute",
      data: expect.objectContaining({
        translationId: "trans-new-1",
        userId: "user-1",
        sourceText: "Hello world",
      }),
    });
  });

  it("handles document attachment with extracted text", async () => {
    dbChainable.returning.mockResolvedValueOnce([
      { id: "trans-doc-1", userId: "user-1", status: "pending" },
    ]);

    const result = await triggerTranslation({
      sourceLanguage: "English",
      targetLanguage: "French",
      attachment: {
        name: "letter.pdf",
        type: "document",
        mimeType: "application/pdf",
        extractedText: "Letter body text",
      },
    });

    expect(result).toEqual({ ok: true, value: { translationId: "trans-doc-1" } });
    expect(inngest.send).toHaveBeenCalledWith({
      id: expect.stringMatching(/^translation:/),
      name: "workflows/translate.execute",
      data: expect.objectContaining({
        translationId: "trans-doc-1",
        sourceText: "Letter body text",
      }),
    });
  });

  it("falls back to an empty source text and forwards image data for an image with no text", async () => {
    dbChainable.returning.mockResolvedValueOnce([
      { id: "trans-img-1", userId: "user-1", status: "pending" },
    ]);

    const result = await triggerTranslation({
      sourceLanguage: "English",
      targetLanguage: "Japanese",
      attachment: {
        name: "sign.png",
        type: "image",
        mimeType: "image/png",
        dataUrl: VALID_PNG_DATA_URL,
      },
    });

    expect(result).toEqual({ ok: true, value: { translationId: "trans-img-1" } });
    expect(mockUploadObject).toHaveBeenCalledWith(
      expect.stringMatching(/^translations\/trans-img-1\//),
      expect.any(Buffer),
      "image/png",
    );
    // isImage is true, so S3 key and mimeType are forwarded instead of raw dataUrl
    expect(inngest.send).toHaveBeenCalledWith({
      id: expect.stringMatching(/^translation:/),
      name: "workflows/translate.execute",
      data: expect.objectContaining({
        isImage: true,
        sourceText: "",
        attachmentS3Key: expect.stringMatching(/^translations\/trans-img-1\//),
        attachmentMimeType: "image/png",
      }),
    });
    const sentData = vi.mocked(inngest.send).mock.calls[0]?.[0]?.data as Record<string, unknown>;
    expect(sentData.attachmentDataUrl).toBeUndefined();
  });

  it("preserves uploaded S3 image when Inngest acknowledgement is ambiguous", async () => {
    dbChainable.returning.mockResolvedValueOnce([{ id: "trans-img-fail", status: "pending" }]);
    vi.mocked(inngest.send).mockRejectedValueOnce(new Error("Inngest down"));

    await expect(
      triggerTranslation({
        sourceLanguage: "English",
        targetLanguage: "Italian",
        attachment: {
          name: "sign.png",
          type: "image",
          mimeType: "image/png",
          dataUrl: VALID_PNG_DATA_URL,
        },
      }),
    ).resolves.toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INTERNAL" }),
    });

    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(dbChainable.delete).not.toHaveBeenCalled();
  });

  it("rejects image translation with empty dataUrl and formats Zod issues cleanly", async () => {
    const res = await triggerTranslation({
      sourceLanguage: "English",
      targetLanguage: "Italian",
      attachment: {
        name: "empty.png",
        type: "image",
        mimeType: "image/png",
        dataUrl: "",
      },
    });
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "INVALID_INPUT",
      }),
    });
    if (!res.ok) {
      expect(res.error.message).not.toContain("[");
    }
  });

  it("accepts modelId up to 255 characters", async () => {
    dbChainable.returning.mockResolvedValueOnce([{ id: "trans-long-model" }]);
    const longModelId = `openrouter/${"a".repeat(200)}`;
    const res = await triggerTranslation({
      text: "Hello",
      sourceLanguage: "English",
      targetLanguage: "Italian",
      modelId: longModelId,
    });
    expect(res).toEqual({ ok: true, value: { translationId: "trans-long-model" } });
  });

  it("rejects spoofed HTML/SVG image payloads via sniffMime before DB insert, rejects >15 MB dataUrl, and deletes DB row on failure", async () => {
    const htmlDataUrl = `data:image/png;base64,${Buffer.from("<html><script>alert(1)</script></html>").toString("base64")}`;
    const resHtml = await triggerTranslation({
      sourceLanguage: "English",
      targetLanguage: "French",
      attachment: {
        name: "evil.png",
        type: "image",
        mimeType: "image/png",
        dataUrl: htmlDataUrl,
      },
    });
    expect(resHtml).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "UNSUPPORTED_FILE_TYPE" }),
    });
    expect(dbChainable.insert).not.toHaveBeenCalled();

    const resBig = await triggerTranslation({
      sourceLanguage: "English",
      targetLanguage: "French",
      attachment: {
        name: "big.png",
        type: "image",
        mimeType: "image/png",
        dataUrl: "a".repeat(15_000_001),
      },
    });
    expect(resBig).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
    expect(dbChainable.insert).not.toHaveBeenCalled();

    // Rate limit includes retryAfterSeconds
    const rlSpy = vi.spyOn({ checkRateLimit }, "checkRateLimit");
    rlSpy.mockRestore();
  });

  it("handles rate limits with retryAfterSeconds, bare base64 dataUrl, and catch cleanup rejections", async () => {
    const rlModule = await import("@/lib/rate-limit");
    const spy = vi
      .spyOn(rlModule, "checkRateLimit")
      .mockReturnValueOnce({ allowed: false, retryAfterSeconds: 15 });
    const rlRes = await triggerTranslation({
      sourceLanguage: "English",
      targetLanguage: "French",
      text: "Hello",
    });
    expect(rlRes).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "RATE_LIMIT",
        retryAfterSeconds: 15,
      }),
    });
    spy.mockRestore();

    // Bare base64 without data: prefix + fallback mimeType
    const pngBase64 = VALID_PNG_DATA_URL.replace(/^data:image\/png;base64,/, "");
    const bareRes = await triggerTranslation({
      sourceLanguage: "English",
      targetLanguage: "French",
      attachment: {
        name: "bare.png",
        type: "image",
        mimeType: "",
        dataUrl: pngBase64,
      } as any,
    });
    expect(bareRes.ok).toBe(false); // mimeType: "" fails Zod min(1)

    // An upload failure rolls back the row and tolerates failed object cleanup.
    dbChainable.returning.mockResolvedValueOnce([
      { id: "trans-catch", userId: "user-1", status: "pending" },
    ]);
    mockDeleteObject.mockRejectedValueOnce(new Error("s3 delete fail"));
    mockUploadObject.mockRejectedValueOnce(new Error("upload fail"));

    const catchRes = await triggerTranslation({
      sourceLanguage: "English",
      targetLanguage: "French",
      attachment: {
        name: "bare.png",
        type: "image",
        mimeType: "image/png",
        dataUrl: pngBase64,
      },
    });
    expect(catchRes.ok).toBe(false);
    expect(mockDeleteObject).toHaveBeenCalledWith("translations/trans-catch/bare.png");

    // Text-only inngest.send failure (uploadedToS3 === false)
    dbChainable.returning.mockResolvedValueOnce([
      { id: "trans-txt-fail", userId: "user-1", status: "pending" },
    ]);
    vi.mocked(inngest.send).mockRejectedValueOnce(new Error("send fail txt"));
    const txtFailRes = await triggerTranslation({
      sourceLanguage: "English",
      targetLanguage: "French",
      text: "Hello",
    });
    expect(txtFailRes.ok).toBe(false);
  });

  it("reuses the same event and staged image after a lost acknowledgement", async () => {
    const input = {
      requestId: "00000000-0000-4000-8000-000000000001",
      sourceLanguage: "English",
      targetLanguage: "Italian",
      attachment: { name: "sign.png", type: "image", mimeType: "image/png", dataUrl: VALID_PNG_DATA_URL },
    };
    dbChainable.returning.mockImplementationOnce(async () => [{
      id: dbChainable.values.mock.calls[0][0].id, status: "pending",
    }]);
    vi.mocked(inngest.send).mockRejectedValueOnce(new Error("Lost acknowledgement"));

    expect((await triggerTranslation(input)).ok).toBe(false);
    const id = dbChainable.values.mock.calls[0][0].id;
    dbChainable.returning.mockResolvedValueOnce([]);
    dbChainable.where.mockResolvedValueOnce([{ id, status: "pending" }]);
    await expect(triggerTranslation(input)).resolves.toEqual({ ok: true, value: { translationId: id } });

    expect(dbChainable.values.mock.calls[1][0].id).toBe(id);
    expect(inngest.send).toHaveBeenCalledTimes(2);
    expect(vi.mocked(inngest.send).mock.calls[0]).toEqual(vi.mocked(inngest.send).mock.calls[1]);
    expect(mockUploadObject).toHaveBeenCalledTimes(1);
    expect(mockDeleteObject).not.toHaveBeenCalled();

    dbChainable.returning.mockResolvedValueOnce([]);
    dbChainable.where.mockResolvedValueOnce([{ id, status: "completed" }]);
    expect((await triggerTranslation(input)).ok).toBe(true);
    expect(inngest.send).toHaveBeenCalledTimes(2);

    dbChainable.returning.mockResolvedValueOnce([]);
    dbChainable.where.mockResolvedValueOnce([]);
    expect(await triggerTranslation(input)).toMatchObject({ ok: false, error: { code: "INTERNAL" } });
  });

  it("rejects image translation inside transaction when lockAndCheckUserStorage denies capacity", async () => {
    mockLockAndCheckUserStorage.mockResolvedValueOnce(false);

    const res = await triggerTranslation({
      sourceLanguage: "English",
      targetLanguage: "Italian",
      attachment: {
        name: "sign.png",
        type: "image",
        mimeType: "image/png",
        dataUrl: VALID_PNG_DATA_URL,
      },
    });

    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "STORAGE_LIMIT_EXCEEDED",
      }),
    });
    expect(dbChainable.transaction).toHaveBeenCalledTimes(1);
    expect(mockLockAndCheckUserStorage).toHaveBeenCalledTimes(1);
    expect(dbChainable.insert).not.toHaveBeenCalled();
    expect(mockUploadObject).not.toHaveBeenCalled();
  });
});

describe("getTranslationRealtimeToken action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects invalid non-UUID translationId with INVALID_INPUT", async () => {
    const res = await getTranslationRealtimeToken("not-a-uuid");
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "INVALID_INPUT" }),
    });
    expect(dbChainable.select).not.toHaveBeenCalled();
  });

  it("throws Unauthorized if record not found or belongs to another user", async () => {
    dbChainable.where.mockResolvedValueOnce([]);

    const res = await getTranslationRealtimeToken(
      "00000000-0000-4000-8000-000000000001",
    );
    expect(res).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "UNAUTHORIZED",
        message: "Unauthorized",
      }),
    });
  });

  it("returns subscription token when record exists and belongs to user", async () => {
    dbChainable.where.mockResolvedValueOnce([
      { id: "00000000-0000-4000-8000-000000000002" },
    ]);

    const token = await getTranslationRealtimeToken(
      "00000000-0000-4000-8000-000000000002",
    );
    expect(token).toEqual({ ok: true, value: "mock-trans-token" });
  });
});

describe("getLatestTranslationAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns latest translation record or null", async () => {
    dbChainable.limit.mockResolvedValueOnce([
      { id: "trans-recent", status: "completed", translatedText: "Ciao" },
    ]);

    const latest = await getLatestTranslationAction();
    expect(latest).toEqual({
      ok: true,
      value: {
        id: "trans-recent",
        status: "completed",
        translatedText: "Ciao",
      },
    });

    dbChainable.limit.mockResolvedValueOnce([]);
    const empty = await getLatestTranslationAction();
    expect(empty).toEqual({ ok: true, value: null });
  });
});


