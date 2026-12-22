import { beforeEach, describe, expect, it, vi } from "vitest";

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  c.select = vi.fn().mockImplementation(() => c);
  c.from = vi.fn().mockImplementation(() => c);
  c.where = vi.fn();
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

const mockFetchProviderWithModel = vi.hoisted(() => vi.fn());
vi.mock("@/lib/chat/fetch-provider-with-model", () => ({
  fetchProviderWithModel: mockFetchProviderWithModel,
}));

const mockResolveDefaultChatProvider = vi.hoisted(() => vi.fn());
vi.mock("@/lib/chat/resolve-default-chat-provider", () => ({
  resolveDefaultChatProvider: mockResolveDefaultChatProvider,
}));

import { RagExtractionEmptyError } from "@/lib/error/rag-extraction-empty-error";
import { resolveOcrModelProvider } from "@/lib/rag/resolve-ocr-model-provider";

describe("resolveOcrModelProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws RagExtractionEmptyError when userSettings has no defaultOcrModelId and never falls back to chat model", async () => {
    chainable.where.mockResolvedValueOnce([{ defaultOcrModelId: null }]);

    await expect(resolveOcrModelProvider("user-1")).rejects.toThrow(
      RagExtractionEmptyError,
    );
    expect(mockFetchProviderWithModel).not.toHaveBeenCalled();
    expect(mockResolveDefaultChatProvider).not.toHaveBeenCalled();
  });

  it("throws RagExtractionEmptyError when userSettings row is missing", async () => {
    chainable.where.mockResolvedValueOnce([]);

    await expect(resolveOcrModelProvider("user-1")).rejects.toThrow(
      "Settings → Providers",
    );
    expect(mockFetchProviderWithModel).not.toHaveBeenCalled();
    expect(mockResolveDefaultChatProvider).not.toHaveBeenCalled();
  });

  it("throws RagExtractionEmptyError with unavailable message when configured defaultOcrModelId cannot be resolved", async () => {
    chainable.where.mockResolvedValueOnce([{ defaultOcrModelId: "ocr-1" }]);
    mockFetchProviderWithModel.mockRejectedValueOnce(new Error("Model deleted"));

    await expect(resolveOcrModelProvider("user-1")).rejects.toThrow(
      "disabled or unavailable",
    );
    expect(mockResolveDefaultChatProvider).not.toHaveBeenCalled();

    chainable.where.mockResolvedValueOnce([{ defaultOcrModelId: "ocr-1" }]);
    mockFetchProviderWithModel.mockRejectedValueOnce("string failure");
    await expect(resolveOcrModelProvider("user-1")).rejects.toThrow(
      "disabled or unavailable",
    );
  });

  it("returns resolved provider when defaultOcrModelId is valid", async () => {
    const resolved = { languageModel: { id: "ocr-model" } };
    chainable.where.mockResolvedValueOnce([{ defaultOcrModelId: "ocr-1" }]);
    mockFetchProviderWithModel.mockResolvedValueOnce(resolved);

    await expect(resolveOcrModelProvider("user-1")).resolves.toBe(resolved);
    expect(mockFetchProviderWithModel).toHaveBeenCalledWith(
      "user-1",
      { recordId: "ocr-1" },
      expect.any(Array),
    );
  });
});
