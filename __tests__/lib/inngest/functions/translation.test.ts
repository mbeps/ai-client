import { beforeEach, describe, expect, it, vi } from "vitest";

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["update", "set", "where"]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  c.returning = vi.fn().mockResolvedValue([{ id: "trans-1" }]);
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

const mockResolveProvider = vi.hoisted(() => vi.fn());
const mockFetchProviderWithModel = vi.hoisted(() => vi.fn());
const mockStreamText = vi.hoisted(() => vi.fn());
const mockDownloadObject = vi.hoisted(() => vi.fn());
const mockDeleteObject = vi.hoisted(() => vi.fn());

vi.mock("@/lib/chat/resolve-default-chat-provider", () => ({
  resolveDefaultChatProvider: mockResolveProvider,
}));

vi.mock("@/lib/chat/fetch-provider-with-model", () => ({
  fetchProviderWithModel: mockFetchProviderWithModel,
}));

vi.mock("@/lib/storage/download-object", () => ({
  downloadObject: mockDownloadObject,
}));

vi.mock("@/lib/storage/delete-object", () => ({
  deleteObject: mockDeleteObject,
}));

vi.mock("ai", () => ({
  streamText: mockStreamText,
}));

import { ERROR_CODE } from "@/lib/error/error-code";
import { inngest } from "@/lib/inngest/client";
import { executeTranslationWorkflow } from "@/lib/inngest/functions/translation";

describe("executeTranslationWorkflow Inngest Function", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockResolveProvider.mockResolvedValue({
      modelId: "gpt-4o",
      sdkProvider: { chat: () => () => {} },
      modelRow: { capVision: true },
    });

    mockFetchProviderWithModel.mockResolvedValue({
      modelId: "custom-model",
      sdkProvider: { chat: () => () => {} },
      modelRow: { capVision: true },
    });

    mockDownloadObject.mockResolvedValue(Buffer.from("fake-image-bytes"));
    mockDeleteObject.mockResolvedValue(undefined);

    mockStreamText.mockReturnValue({
      stream: (async function* () {
        yield { type: "text-delta", text: "Ciao " };
        yield { type: "text-delta", text: "mondo!" };
      })(),
    });
  });

  it("streams translation tokens and marks record as completed", async () => {
    const fn = (executeTranslationWorkflow as any).fn;

    const result = await fn({
      event: {
        data: {
          translationId: "trans-1",
          userId: "user-1",
          sourceLanguage: "English",
          targetLanguage: "Italian",
          sourceText: "Hello world!",
        },
      },
    });

    expect(result).toEqual({
      success: true,
      translationId: "trans-1",
      translatedText: "Ciao mondo!",
    });

    expect(chainable.update).toHaveBeenCalled();
    expect(chainable.set).toHaveBeenCalledWith({ status: "translating" });
    expect(chainable.set).toHaveBeenCalledWith({
      status: "completed",
      translatedText: "Ciao mondo!",
    });

    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      { type: "start", translationId: "trans-1" },
    );
    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      { type: "text-delta", text: "Ciao " },
    );
    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      { type: "text-delta", text: "mondo!" },
    );
    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      { type: "finish", translatedText: "Ciao mondo!" },
    );
  });

  it("coalesces rapid text chunks within 40ms window", async () => {
    mockStreamText.mockReturnValue({
      stream: (async function* () {
        yield { type: "text-delta", text: "Chunk 1 " };
        yield { type: "text-delta", text: "Chunk 2 " };
        yield { type: "text-delta", text: "Chunk 3" };
      })(),
    });

    const fn = (executeTranslationWorkflow as any).fn;

    const result = await fn({
      event: {
        data: {
          translationId: "trans-coalesce",
          userId: "user-1",
          sourceLanguage: "English",
          targetLanguage: "Spanish",
          sourceText: "Test coalesce",
        },
      },
    });

    expect(result.success).toBe(true);
    const textDeltaCalls = (inngest.realtime.publish as any).mock.calls.filter(
      (call: any[]) => call[1]?.type === "text-delta",
    );
    expect(textDeltaCalls.length).toBeLessThan(3);
  });

  it("handles empty stream without emitting text-delta", async () => {
    mockStreamText.mockReturnValue({
      stream: (async function* () {})(),
    });

    const fn = (executeTranslationWorkflow as any).fn;

    const result = await fn({
      event: {
        data: {
          translationId: "trans-empty",
          userId: "user-1",
          sourceLanguage: "English",
          targetLanguage: "Spanish",
          sourceText: "",
        },
      },
    });

    expect(result.success).toBe(true);
    const textDeltaCalls = (inngest.realtime.publish as any).mock.calls.filter(
      (call: any[]) => call[1]?.type === "text-delta",
    );
    expect(textDeltaCalls.length).toBe(0);
  });

  it("resolves specific model when modelId is provided", async () => {
    const fn = (executeTranslationWorkflow as any).fn;

    await fn({
      event: {
        data: {
          translationId: "trans-2",
          userId: "user-1",
          sourceLanguage: "auto",
          targetLanguage: "Spanish",
          sourceText: "Hello",
          modelId: "custom-model",
          reasoningEffort: "high",
        },
      },
    });

    expect(mockFetchProviderWithModel).toHaveBeenCalledWith("user-1", {
      modelId: "custom-model",
    });
    expect(mockStreamText).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: { "x-ai-client-reasoning-effort": "high" },
      }),
    );
  });

  it("handles image attachments with attachmentS3Key and mimeType", async () => {
    const imageBuf = Buffer.from("png-bytes-1");
    mockDownloadObject.mockResolvedValueOnce(imageBuf);
    const fn = (executeTranslationWorkflow as any).fn;

    await fn({
      event: {
        data: {
          translationId: "trans-3",
          userId: "user-1",
          sourceLanguage: "English",
          targetLanguage: "French",
          sourceText: "",
          isImage: true,
          attachmentS3Key: "translations/user-1/img1.png",
          attachmentMimeType: "image/png",
        },
      },
    });

    expect(mockDownloadObject).toHaveBeenCalledWith(
      "translations/user-1/img1.png",
      expect.objectContaining({ maxBytes: 15 * 1024 * 1024 }),
    );
    expect(mockStreamText).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: [
          expect.objectContaining({
            content: expect.arrayContaining([
              expect.objectContaining({ type: "text" }),
              expect.objectContaining({
                type: "file",
                data: imageBuf,
                mediaType: "image/png",
              }),
            ]),
          }),
        ],
      }),
    );
  });

  it("defaults mime type to image/png when the event omits attachmentMimeType", async () => {
    const imageBuf = Buffer.from("png-bytes-2");
    mockDownloadObject.mockResolvedValueOnce(imageBuf);
    const fn = (executeTranslationWorkflow as any).fn;

    await fn({
      event: {
        data: {
          translationId: "trans-4",
          userId: "user-1",
          sourceLanguage: "English",
          targetLanguage: "Dutch",
          sourceText: "",
          isImage: true,
          attachmentS3Key: "translations/user-1/img2.png",
          attachmentMimeType: undefined,
        },
      },
    });

    expect(mockStreamText).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: [
          expect.objectContaining({
            content: expect.arrayContaining([
              expect.objectContaining({ type: "text" }),
              expect.objectContaining({
                type: "file",
                data: imageBuf,
                mediaType: "image/png",
              }),
            ]),
          }),
        ],
      }),
    );
  });

  it("handles failure by updating status to failed and emitting error", async () => {
    mockStreamText.mockImplementationOnce(() => {
      throw new Error("Provider stream exploded");
    });

    const fn = (executeTranslationWorkflow as any).fn;

    await expect(
      fn({
        event: {
          data: {
            translationId: "trans-err",
            userId: "user-1",
            sourceLanguage: "English",
            targetLanguage: "German",
            sourceText: "Test error",
          },
        },
      }),
    ).rejects.toThrow("Provider stream exploded");

    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        errorMessage: expect.stringMatching(/Something went wrong/),
      }),
    );

    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: "error",
        message: expect.stringMatching(/Something went wrong/),
        code: "INTERNAL",
      }),
    );
  });

  it("skips emitting duplicate error and returns cancelled when translation was already marked failed", async () => {
    chainable.returning
      .mockResolvedValueOnce([{ id: "trans-already-failed" }])
      .mockResolvedValueOnce([]);
    mockStreamText.mockImplementationOnce(() => {
      throw new Error("Aborted mid-stream");
    });

    const fn = (executeTranslationWorkflow as any).fn;
    await expect(
      fn({
        event: {
          data: {
            translationId: "trans-already-failed",
            userId: "user-1",
            sourceLanguage: "English",
            targetLanguage: "German",
            sourceText: "Hello",
          },
        },
      }),
    ).resolves.toEqual({
      success: false,
      cancelled: true,
      translationId: "trans-already-failed",
    });

    const errorCalls = (inngest.realtime.publish as any).mock.calls.filter(
      (call: any[]) => call[1]?.type === "error",
    );
    expect(errorCalls).toHaveLength(0);
  });

  it("reports a generic failure message when the provider rejects with a non-Error", async () => {
    // A provider SDK may reject with a bare value rather than an Error.
    // classifyProviderError cannot classify it, and `error.message` does not
    // exist, so the workflow must fall back to the generic string.
    mockStreamText.mockImplementationOnce(() => {
      // biome-ignore lint/complexity/noUselessThisAlias: deliberate bare throw
      throw "provider returned a bare string";
    });

    const fn = (executeTranslationWorkflow as any).fn;

    await expect(
      fn({
        event: {
          data: {
            translationId: "trans-bare",
            userId: "user-1",
            sourceLanguage: "English",
            targetLanguage: "German",
            sourceText: "Test error",
          },
        },
      }),
    ).rejects.toBe("provider returned a bare string");

    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        errorMessage: expect.stringMatching(/Something went wrong/),
      }),
    );

    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: "error",
        message: expect.stringMatching(/Something went wrong/),
        code: "INTERNAL",
      }),
    );
  });

  it("survives transient realtime publish failures and successfully completes translation", async () => {
    vi.mocked(inngest.realtime.publish).mockRejectedValue(new Error("Connection reset by peer"));

    const fn = (executeTranslationWorkflow as any).fn;

    const result = await fn({
      event: {
        data: {
          translationId: "trans-resilient",
          userId: "user-1",
          sourceLanguage: "English",
          targetLanguage: "Italian",
          sourceText: "Hello world!",
        },
      },
    });

    expect(result).toEqual({
      success: true,
      translationId: "trans-resilient",
      translatedText: "Ciao mondo!",
    });

    expect(chainable.set).toHaveBeenCalledWith({
      status: "completed",
      translatedText: "Ciao mondo!",
    });
  });

  it("survives transient non-Error realtime publish failures", async () => {
    vi.mocked(inngest.realtime.publish).mockRejectedValue("string publish rejection");

    const fn = (executeTranslationWorkflow as any).fn;

    const result = await fn({
      event: {
        data: {
          translationId: "trans-resilient-str",
          userId: "user-1",
          sourceLanguage: "English",
          targetLanguage: "Italian",
          sourceText: "Hello world!",
        },
      },
    });

    expect(result).toEqual({
      success: true,
      translationId: "trans-resilient-str",
      translatedText: "Ciao mondo!",
    });
  });

  it("treats 'Detect Language' as automatically detected language and preserves vision user notes", async () => {
    const fn = (executeTranslationWorkflow as any).fn;

    await fn({
      event: {
        data: {
          translationId: "trans-s3-img",
          userId: "user-1",
          sourceLanguage: "Detect Language",
          targetLanguage: "French",
          sourceText: "Keep table formatting",
          isImage: true,
          attachmentS3Key: "translations/trans-s3-img/sign.png",
        },
      },
    });

    expect(mockDownloadObject).toHaveBeenCalledWith(
      "translations/trans-s3-img/sign.png",
      expect.any(Object),
    );
    expect(mockDeleteObject).toHaveBeenCalledWith(
      "translations/trans-s3-img/sign.png",
    );

    const streamCall = mockStreamText.mock.calls[0]?.[0];
    const parts = streamCall?.messages?.[0]?.content as Array<{
      type: string;
      text?: string;
      mediaType?: string;
    }>;
    expect(parts[0]?.text).toContain("automatically detected language");
    expect(parts[0]?.text).toContain("Keep table formatting");
    expect(parts[1]).toEqual(
      expect.objectContaining({
        type: "file",
        mediaType: "image/png",
      }),
    );
  });

  it("throws when model does not support vision for image translation and still deletes S3 key", async () => {
    mockResolveProvider.mockResolvedValueOnce({
      modelId: "text-only",
      sdkProvider: { chat: () => () => {} },
      modelRow: { capVision: false },
    });

    const fn = (executeTranslationWorkflow as any).fn;

    await expect(
      fn({
        event: {
          data: {
            translationId: "trans-no-vision",
            userId: "user-1",
            sourceLanguage: "English",
            targetLanguage: "French",
            sourceText: "",
            isImage: true,
            attachmentS3Key: "translations/trans-no-vision/img.png",
            attachmentMimeType: "image/jpeg",
          },
        },
      }),
    ).rejects.toMatchObject({
      error: {
        code: ERROR_CODE.ATTACHMENT_VISION_UNSUPPORTED,
      },
    });

    expect(inngest.realtime.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: "error",
        code: ERROR_CODE.ATTACHMENT_VISION_UNSUPPORTED,
      }),
    );

    expect(mockDeleteObject).toHaveBeenCalledWith(
      "translations/trans-no-vision/img.png",
    );
  });

  it("rejects a failed claim without deleting the input before onFailure", async () => {
    const attachmentS3Key = "translations/trans-claim/img.png";
    const event = { data: { translationId: "trans-claim", userId: "user-1", attachmentS3Key } };
    const failure = new Error("Unable to claim translation");
    chainable.returning.mockRejectedValueOnce(failure);
    await expect((executeTranslationWorkflow as any).fn({ event })).rejects.toBe(failure);
    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(mockStreamText).not.toHaveBeenCalled();
    const fnConfig = (executeTranslationWorkflow as any).config ?? (executeTranslationWorkflow as any).opts;
    await fnConfig.onFailure({ event: { data: { event } }, error: failure });
    expect(mockDeleteObject).toHaveBeenCalledWith(attachmentS3Key);
  });

  it("aborts early without emitting start/finish when cancelled before translating, skips finish if cancelled mid-stream, defines cancelOn/onFailure, and passes streamText timeout", async () => {
    const fnConfig = (executeTranslationWorkflow as any).config ?? (executeTranslationWorkflow as any).opts ?? executeTranslationWorkflow;
    expect(fnConfig.cancelOn).toEqual([
      { event: "workflows/translate.cancel", match: "data.translationId" },
    ]);
    expect(typeof fnConfig.onFailure).toBe("function");

    // 1. Pre-cancelled before translating
    chainable.returning.mockResolvedValueOnce([]);
    const fn = (executeTranslationWorkflow as any).fn;
    const cancelledRes = await fn({
      event: {
        data: {
          translationId: "trans-cancelled",
          userId: "user-1",
          sourceLanguage: "English",
          targetLanguage: "French",
          sourceText: "Hello",
        },
      },
    });
    expect(cancelledRes).toEqual({
      success: false,
      cancelled: true,
      translationId: "trans-cancelled",
    });
    expect(inngest.realtime.publish).not.toHaveBeenCalled();
    expect(mockStreamText).not.toHaveBeenCalled();

    // 2. Cancelled mid-stream (completed .returning() is empty)
    chainable.returning
      .mockResolvedValueOnce([{ id: "trans-mid-cancel" }])
      .mockResolvedValueOnce([]);
    const midCancel = await fn({
      event: {
        data: {
          translationId: "trans-mid-cancel",
          userId: "user-1",
          sourceLanguage: "English",
          targetLanguage: "French",
          sourceText: "Hello",
        },
      },
    });
    expect(midCancel).toEqual({ success: false, cancelled: true, translationId: "trans-mid-cancel" });
    expect(mockStreamText).toHaveBeenCalledWith(
      expect.objectContaining({
        timeout: { firstChunkMs: 180_000, stepMs: 260_000 },
        abortSignal: expect.objectContaining({ aborted: false }),
      }),
    );
    const finishCalls = (inngest.realtime.publish as any).mock.calls.filter(
      (call: any[]) => call[1]?.type === "finish",
    );
    expect(finishCalls).toHaveLength(0);

    // 3. onFailure marks failed and cleans up S3 key (and tolerates deleteObject rejection)
    mockDeleteObject.mockRejectedValueOnce(new Error("s3 cleanup err"));
    await fnConfig.onFailure({
      event: {
        data: {
          event: {
            data: {
              translationId: "trans-fail-hook",
              attachmentS3Key: "translations/trans-fail-hook/img.png",
            },
          },
        },
      },
      error: new Error("boom"),
    });
    expect(mockDeleteObject).toHaveBeenCalledWith(
      "translations/trans-fail-hook/img.png",
    );

    await fnConfig.onFailure({
      event: {
        data: {
          event: {
            data: {
              translationId: "trans-fail-no-img",
            },
          },
        },
      },
      error: new Error("boom"),
    });

    // 4. finally block tolerates deleteObject rejection (both Error and non-Error)
    mockDeleteObject.mockRejectedValueOnce(new Error("finally s3 err"));
    await fn({
      event: {
        data: {
          translationId: "trans-finally-err",
          userId: "user-1",
          sourceLanguage: "English",
          targetLanguage: "French",
          sourceText: "",
          isImage: true,
          attachmentS3Key: "translations/trans-finally-err/img.png",
        },
      },
    });

    mockDeleteObject.mockRejectedValueOnce("finally-str-err");
    await fn({
      event: {
        data: {
          translationId: "trans-finally-str",
          userId: "user-1",
          sourceLanguage: "English",
          targetLanguage: "French",
          sourceText: "",
          isImage: true,
          attachmentS3Key: "translations/trans-finally-str/img.png",
        },
      },
    });
  });

  it("marks translation failed when result.stream emits an error chunk", async () => {
    mockStreamText.mockReturnValueOnce({
      stream: (async function* () {
        yield { type: "text-delta", text: "Partial " };
        yield { type: "error", error: new Error("upstream stream error") };
      })(),
    });
    const fn = (executeTranslationWorkflow as any).fn;

    await expect(
      fn({
        event: {
          data: {
            translationId: "trans-stream-err",
            userId: "user-1",
            sourceLanguage: "English",
            targetLanguage: "French",
            sourceText: "Hello",
          },
        },
      }),
    ).rejects.toThrow("upstream stream error");

    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed" }),
    );

    mockStreamText.mockReturnValueOnce({
      stream: (async function* () {
        yield { type: "start" };
        yield { type: "error" };
      })(),
    });
    await expect(
      fn({
        event: {
          data: {
            translationId: "trans-stream-err-empty",
            userId: "user-1",
            sourceLanguage: "English",
            targetLanguage: "French",
            sourceText: "Hello",
          },
        },
      }),
    ).rejects.toThrow("Translation stream failed");
  });

  it("marks translation failed when abortSignal is aborted before stream completes", async () => {
    mockStreamText.mockImplementationOnce(({ abortSignal }: any) => {
      // Simulate abort occurring during stream consumption without yielding an error part
      const stream = (async function* () {
        yield { type: "text-delta", text: "Partial" };
      })();
      if (abortSignal) {
        Object.defineProperty(abortSignal, "aborted", { value: true });
      }
      return { stream };
    });
    const fn = (executeTranslationWorkflow as any).fn;

    await expect(
      fn({
        event: {
          data: {
            translationId: "trans-stream-abort",
            userId: "user-1",
            sourceLanguage: "English",
            targetLanguage: "French",
            sourceText: "Hello",
          },
        },
      }),
    ).rejects.toThrow("Translation aborted");
  });
});

