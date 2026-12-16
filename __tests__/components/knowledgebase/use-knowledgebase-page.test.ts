import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { KbDocumentRow } from "@/types/knowledgebase/kb-document-row";
import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";

const mockGetKnowledgebase = vi.hoisted(() => vi.fn());
const mockListDocuments = vi.hoisted(() => vi.fn());
const mockReindexKnowledgebase = vi.hoisted(() => vi.fn());
const mockUpdateKnowledgebase = vi.hoisted(() => vi.fn());
const mockDeleteKnowledgebase = vi.hoisted(() => vi.fn());
const mockUploadKbDocument = vi.hoisted(() => vi.fn());
const mockIngestKbDocument = vi.hoisted(() => vi.fn());
const mockGetUserSettings = vi.hoisted(() => vi.fn());
const mockUseUserModels = vi.hoisted(() => vi.fn());
const mockUseRagConfig = vi.hoisted(() => vi.fn());
const mockUseEntityOptions = vi.hoisted(() => vi.fn());
const mockToast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/actions/knowledgebases/get-knowledgebase", () => ({
  getKnowledgebase: mockGetKnowledgebase,
}));
vi.mock("@/actions/knowledgebases/list-documents", () => ({
  listDocuments: mockListDocuments,
}));
vi.mock("@/actions/knowledgebases/reindex-knowledgebase", () => ({
  reindexKnowledgebase: mockReindexKnowledgebase,
}));
vi.mock("@/actions/knowledgebases/update-knowledgebase", () => ({
  updateKnowledgebase: mockUpdateKnowledgebase,
}));
vi.mock("@/actions/knowledgebases/delete-knowledgebase", () => ({
  deleteKnowledgebase: mockDeleteKnowledgebase,
}));
vi.mock("@/actions/knowledgebases/upload-kb-document", () => ({
  uploadKbDocument: mockUploadKbDocument,
}));
vi.mock("@/actions/knowledgebases/ingest-kb-document", () => ({
  ingestKbDocument: mockIngestKbDocument,
}));
vi.mock("@/actions/user-settings/get-user-settings", () => ({
  getUserSettings: mockGetUserSettings,
}));
vi.mock("@/hooks/use-user-models", () => ({
  useUserModels: mockUseUserModels,
}));
vi.mock("@/hooks/use-rag-config", () => ({
  useRagConfig: mockUseRagConfig,
}));
vi.mock("@/hooks/use-entity-options", () => ({
  useEntityOptions: mockUseEntityOptions,
}));
vi.mock("sonner", () => ({
  toast: mockToast,
}));
vi.mock("@/lib/logger", () => ({
  getLogger: () => ({ error: vi.fn() }),
}));

import { useKnowledgebasePageState } from "@/components/knowledgebase/use-knowledgebase-page";

function makeKb(overrides: Partial<KnowledgebaseRow> = {}): KnowledgebaseRow {
  return {
    id: "kb-1",
    userId: "user-1",
    name: "KB 1",
    description: "Desc 1",
    embeddingModel: "embed-1",
    dimensions: 1536,
    metadataModelId: null,
    indexStatus: "ready",
    lastIndexedAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

function makeDoc(overrides: Partial<KbDocumentRow> = {}): KbDocumentRow {
  return {
    id: "doc-1",
    kbId: "kb-1",
    userId: "user-1",
    name: "doc.pdf",
    mimeType: "application/pdf",
    size: 100,
    s3Key: "kb/kb-1/doc-1/doc.pdf",
    status: "ready",
    statusMessage: null,
    chunkCount: 1,
    tokenCount: 10,
    truncated: false,
    documentType: "general",
    summary: "",
    keyEntities: [],
    tableOfContents: [],
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

describe("useKnowledgebasePageState", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();

    mockUseRagConfig.mockReturnValue({
      ragMode: "hybrid",
      requiresEmbedding: true,
    });
    mockUseUserModels.mockImplementation((type?: string) => ({
      models:
        type === "chat"
          ? [{ id: "chat-1", label: "GPT-4o Mini", providerName: "OpenRouter" }]
          : [{ id: "embed-1", label: "Embed 1", providerName: "OpenAI" }],
      isLoading: false,
    }));
    mockUseEntityOptions.mockReturnValue({
      handleDelete: vi.fn(),
      isDeleting: false,
    });
    mockGetUserSettings.mockResolvedValue({
      ok: true,
      value: {
        defaultEmbeddingModelId: "embed-1",
        defaultKbModelId: null,
        defaultChatModelId: "chat-1",
      },
    });
  });

  it("resets isLoading and hasAutoTriggeredReindexRef when kbId changes", async () => {
    mockGetKnowledgebase.mockImplementation(async (id: string) => ({
      ok: true,
      value: makeKb({ id, indexStatus: "stale" }),
    }));
    mockListDocuments.mockResolvedValue({ ok: true, value: [] });
    mockReindexKnowledgebase.mockResolvedValue({ ok: true, value: undefined });

    const { result, rerender } = renderHook(
      ({ id }) => useKnowledgebasePageState(id),
      { initialProps: { id: "kb-1" } },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(result.current.isLoading).toBe(false);
    expect(mockReindexKnowledgebase).toHaveBeenCalledWith("kb-1");

    // Switch to kb-2 -> isLoading resets to true, then resolves and auto-reindexes kb-2
    rerender({ id: "kb-2" });
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(result.current.isLoading).toBe(false);
    expect(mockReindexKnowledgebase).toHaveBeenCalledWith("kb-2");
  });

  it("skips overlapping polling ticks when a poll is already in flight and ignores late responses after unmount", async () => {
    let resolvePoll!: (val: { ok: true; value: KbDocumentRow[] }) => void;
    mockGetKnowledgebase.mockResolvedValue({
      ok: true,
      value: makeKb({ id: "kb-1", indexStatus: "indexing" }),
    });
    mockListDocuments
      .mockResolvedValueOnce({
        ok: true,
        value: [makeDoc({ status: "processing" })],
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePoll = resolve;
          }),
      );

    const { unmount } = renderHook(() => useKnowledgebasePageState("kb-1"));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(mockListDocuments).toHaveBeenCalledTimes(1);

    // 1s tick starts second poll (stays in flight)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(mockListDocuments).toHaveBeenCalledTimes(2);

    // Next 1s tick MUST be skipped while poll 2 is still in flight
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(mockListDocuments).toHaveBeenCalledTimes(2);

    // Unmount before poll 2 resolves
    unmount();
    await act(async () => {
      resolvePoll({ ok: true, value: [makeDoc({ status: "ready" })] });
    });
  });
});
