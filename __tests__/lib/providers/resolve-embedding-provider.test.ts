import { describe, expect, it, vi } from "vitest";
import { ProviderNotConfiguredError } from "@/lib/error/provider-not-configured-error";
import { resolveEmbeddingProvider } from "@/lib/providers/resolve-embedding-provider";

const dbMock = vi.hoisted(() => ({
  select: vi.fn(),
}));

vi.mock("@/drizzle/db", () => ({ db: dbMock }));

const fetchProviderWithModelMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/chat/fetch-provider-with-model", () => ({
  fetchProviderWithModel: fetchProviderWithModelMock,
}));

describe("resolveEmbeddingProvider", () => {
  it("resolves via userSettings defaultEmbeddingModelId when present", async () => {
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ defaultEmbeddingModelId: "embed-uuid" }]),
    };
    dbMock.select.mockReturnValue(mockSelect);
    const resolved = { modelId: "text-embedding-3-small" };
    fetchProviderWithModelMock.mockResolvedValue(resolved);

    const result = await resolveEmbeddingProvider("user-1");
    expect(result).toBe(resolved);
    expect(fetchProviderWithModelMock).toHaveBeenCalledWith(
      "user-1",
      { recordId: "embed-uuid" },
      expect.any(Array),
    );
  });

  it("falls back when default resolution fails", async () => {
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      innerJoin: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([{ id: "fallback-embed" }]),
    };
    dbMock.select.mockReturnValueOnce({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ defaultEmbeddingModelId: "bad-uuid" }]),
    }).mockReturnValue(mockSelect);

    fetchProviderWithModelMock
      .mockRejectedValueOnce(new Error("Failed"))
      .mockResolvedValueOnce({ modelId: "fallback-embed-model" });

    const result = await resolveEmbeddingProvider("user-1");
    expect(result).toEqual({ modelId: "fallback-embed-model" });
  });

  it("handles non-Error rejection when resolving default embedding model", async () => {
    const mockSelect = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      innerJoin: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([{ id: "fallback-embed" }]),
    };
    dbMock.select.mockReturnValueOnce({
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ defaultEmbeddingModelId: "bad-uuid" }]),
    }).mockReturnValue(mockSelect);

    fetchProviderWithModelMock
      .mockRejectedValueOnce("String error failure")
      .mockResolvedValueOnce({ modelId: "fallback-embed-model" });

    const result = await resolveEmbeddingProvider("user-1");
    expect(result).toEqual({ modelId: "fallback-embed-model" });
  });

  it("throws when no embedding model configured", async () => {
    dbMock.select
      .mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([]),
      })
      .mockReturnValueOnce({
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([]),
      });

    await expect(resolveEmbeddingProvider("user-1")).rejects.toThrow(
      ProviderNotConfiguredError,
    );
  });
});
