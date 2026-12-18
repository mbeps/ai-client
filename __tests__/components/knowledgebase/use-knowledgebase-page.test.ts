import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

import { useKnowledgebasePageState, useKnowledgebaseSettings } from "@/components/knowledgebase/use-knowledgebase-page";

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
    mockGetKnowledgebase.mockResolvedValue({ ok: true, value: makeKb() });
    mockListDocuments.mockResolvedValue({ ok: true, value: [] });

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

  afterEach(() => vi.useRealTimers());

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

  it("submits an uploaded file once and upserts the row when a concurrent poll already returned it", async () => {
    const receipt = Promise.withResolvers<unknown>();
    const doc = makeDoc({ status: "pending" });
    mockUploadKbDocument.mockReturnValueOnce(receipt.promise);
    mockIngestKbDocument.mockResolvedValueOnce({ ok: true, value: undefined });
    mockListDocuments.mockResolvedValueOnce({ ok: true, value: [] })
      .mockResolvedValueOnce({ ok: true, value: [doc] })
      .mockResolvedValueOnce({ ok: true, value: [makeDoc()] });
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(() => vi.advanceTimersByTimeAsync(1));
    const file = new File(["document"], "doc.pdf", { type: "application/pdf" });
    let uploading!: Promise<void>;
    act(() => { uploading = result.current.docs.handleUploadFile(file); });
    expect(result.current.docs.displayDocuments).toEqual([
      expect.objectContaining({ name: file.name, status: "pending", ingestSteps: expect.objectContaining({ uploading: { status: "loading" } }) }),
    ]);
    const form = mockUploadKbDocument.mock.lastCall?.[0] as FormData;
    expect(form.get("file")).toBe(file);
    expect(form.get("kbId")).toBe("kb-1");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    await act(async () => {
      receipt.resolve({ ok: true, value: doc });
      await uploading;
    });
    expect(mockIngestKbDocument).toHaveBeenCalledExactlyOnceWith("doc-1");
    expect(result.current.docs.displayDocuments.map(({ id }) => id)).toEqual(["doc-1"]);
    expect(mockToast.success).toHaveBeenCalledWith('"doc.pdf" uploaded and queued for processing');
    mockGetKnowledgebase.mockClear();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.docs.hasInFlightDocs).toBe(false);
    expect(mockGetKnowledgebase).toHaveBeenCalledWith("kb-1");
    act(() => result.current.docs.handleDeleted("doc-1"));
    expect(result.current.docs.documents).toEqual([]);
  });

  it.each([
    [{ ok: false, error: { message: "Upload refused" } }, "Upload refused", false],
    [{ ok: false, error: { message: "" } }, "Upload failed", false],
    [new Error("Network unavailable"), "Network unavailable", true],
    ["network unavailable", "Upload failed", true],
  ])("removes a pending upload placeholder when upload fails (%j)", async (response, error, rejected) => {
    if (rejected) mockUploadKbDocument.mockRejectedValueOnce(response);
    else mockUploadKbDocument.mockResolvedValueOnce(response);
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(() => vi.advanceTimersByTimeAsync(1));
    await act(() => result.current.docs.handleUploadFile(new File(["text"], "upload.txt")));
    expect(result.current.docs.displayDocuments).toEqual([]);
    expect(mockIngestKbDocument).not.toHaveBeenCalled();
    expect(mockToast.error).toHaveBeenCalledWith(error);
  });

  it.each(["Ingestion refused", ""])("retains the uploaded document as failed on an ingestion error (%j)", async (message) => {
    mockUploadKbDocument.mockResolvedValueOnce({ ok: true, value: makeDoc({ status: "pending" }) });
    mockIngestKbDocument.mockResolvedValueOnce({ ok: false, error: { message } });
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(() => vi.advanceTimersByTimeAsync(1));
    await act(() => result.current.docs.handleUploadFile(new File(["text"], "doc.pdf")));
    expect(result.current.docs.documents).toEqual([
      expect.objectContaining({ id: "doc-1", status: "failed", statusMessage: message || "Ingestion failed" }),
    ]);
  });

  it.each([
    [true, true, true],
    [true, false, true],
    [false, false, false],
  ])("only requires an embedding model in embedding modes (%s, loading=%s)", async (requiresEmbedding, isLoading, isDisabled) => {
    mockUseRagConfig.mockReturnValue({ ragMode: requiresEmbedding ? "vector" : "file_read", requiresEmbedding });
    mockUseUserModels.mockReturnValue({ models: [], isLoading });
    mockGetUserSettings.mockRejectedValueOnce(new Error("Settings unavailable"));
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(result.current.embeddingModelLabel).toBe("Not configured");
    expect(result.current.isUploadDisabled).toBe(isDisabled);
    expect(result.current.hasNoModels).toBe(requiresEmbedding && !isLoading);
    expect(result.current.globalKbModelLabel).toBeUndefined();
  });

  it("chooses settings defaults over the first available models", async () => {
    mockUseUserModels.mockImplementation((type) => ({
      models: [
        { id: `${type}-first`, label: "Fallback" },
        { id: `${type}-default`, label: `${type} default` },
      ],
      isLoading: false,
    }));
    mockGetUserSettings.mockResolvedValueOnce({ ok: true, value: {
      defaultEmbeddingModelId: "embedding-default", defaultKbModelId: "chat-default",
    } });
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(result.current.embeddingModelLabel).toBe("embedding default");
    expect(result.current.globalKbModelLabel).toBe("chat default");
    const onDelete = mockUseEntityOptions.mock.lastCall?.[0].onDelete;
    await onDelete("kb-1");
    expect(mockDeleteKnowledgebase).toHaveBeenCalledExactlyOnceWith("kb-1");
  });

  it.each([
    [{ ok: false, error: { message: "" } }, false, "Failed to start re-indexing"],
    [{ ok: false, error: { message: "Index locked" } }, false, "Index locked"],
    [new Error("Unavailable"), true, "Failed to start re-indexing"],
  ])("reports reindex errors (%j)", async (response, rejected, error) => {
    if (rejected) mockReindexKnowledgebase.mockRejectedValueOnce(response);
    else mockReindexKnowledgebase.mockResolvedValueOnce(response);
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(() => vi.advanceTimersByTimeAsync(1));
    await act(() => result.current.handleReindex());
    expect(mockToast.error).toHaveBeenCalledWith(error);
  });

  it("skips manual reindex while an index request is already running", async () => {
    mockGetKnowledgebase.mockResolvedValueOnce({ ok: true, value: makeKb({ indexStatus: "indexing" }) });
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(() => vi.advanceTimersByTimeAsync(1));
    await act(() => result.current.handleReindex());
    expect(mockReindexKnowledgebase).not.toHaveBeenCalled();
  });

  it("does not apply a stale detail response after switching knowledge bases", async () => {
    const pending = Promise.withResolvers<unknown>();
    mockGetKnowledgebase.mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ ok: true, value: makeKb({ id: "kb-2" }) });
    mockListDocuments.mockResolvedValueOnce({ ok: false, error: { message: "Unavailable" } });
    const { result, rerender } = renderHook(({ id }) => useKnowledgebasePageState(id), {
      initialProps: { id: "kb-1" },
    });
    rerender({ id: "kb-2" });
    await act(() => vi.advanceTimersByTimeAsync(1));
    await act(async () => pending.resolve({ ok: true, value: makeKb() }));
    expect(result.current.kb?.id).toBe("kb-2");
    expect(result.current.isLoading).toBe(false);
  });

  it("ignores a failed detail request after disposal", async () => {
    const detail = Promise.withResolvers<unknown>();
    const settings = Promise.withResolvers<unknown>();
    mockGetKnowledgebase.mockReturnValueOnce(detail.promise);
    mockGetUserSettings.mockReturnValueOnce(settings.promise);
    const { result, unmount } = renderHook(() => useKnowledgebasePageState("kb-1"));
    unmount();
    await act(async () => {
      detail.reject(new Error("Disconnected"));
      settings.resolve({ ok: true, value: {} });
    });
    expect(result.current.kb).toBeNull();
  });

  it("ends loading after a request error and leaves a missing base unset", async () => {
    mockGetKnowledgebase.mockRejectedValueOnce(new Error("Disconnected"))
      .mockResolvedValueOnce({ ok: false, error: { message: "Missing" } });
    mockGetUserSettings.mockResolvedValueOnce({ ok: false });
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(result.current.isLoading).toBe(false);
    await act(() => result.current.fetchKb());
    expect(result.current.kb).toBeNull();
  });

  it("skips overlapping detail polls and stops polling once reindexing settles", async () => {
    const pending = Promise.withResolvers<unknown>();
    mockGetKnowledgebase
      .mockResolvedValueOnce({ ok: true, value: makeKb({ indexStatus: "indexing" }) })
      .mockReturnValueOnce(pending.promise);
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(() => vi.advanceTimersByTimeAsync(1));
    await act(() => vi.advanceTimersByTimeAsync(6010));
    expect(mockGetKnowledgebase).toHaveBeenCalledTimes(2);
    await act(async () => pending.resolve({ ok: true, value: makeKb() }));
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(mockGetKnowledgebase).toHaveBeenCalledTimes(2);
    expect(result.current.kb?.indexStatus).toBe("ready");
  });

  it("preserves dirty settings across refreshes and refreshes the saved detail", async () => {
    const saved = vi.fn();
    mockUpdateKnowledgebase.mockResolvedValueOnce({ ok: true, value: makeKb() });
    const { result, rerender } = renderHook(({ kb }) => useKnowledgebaseSettings(kb, saved), {
      initialProps: { kb: null as KnowledgebaseRow | null },
    });
    await act(() => result.current.handleSaveSettings());
    expect(mockUpdateKnowledgebase).not.toHaveBeenCalled();
    rerender({ kb: makeKb({ description: null }) });
    expect(result.current.description).toBe("");
    act(() => {
      result.current.setName("Knowledge");
      result.current.setDescription("Updated");
      result.current.setMetadataModelId("chat-1");
    });
    rerender({ kb: makeKb({ name: "Refreshed" }) });
    expect(result.current.name).toBe("Knowledge");
    await act(() => result.current.handleSaveSettings());
    expect(mockUpdateKnowledgebase).toHaveBeenCalledExactlyOnceWith("kb-1", {
      name: "Knowledge", description: "Updated", metadataModelId: "chat-1",
    });
    expect(saved).toHaveBeenCalledOnce();
    expect(result.current.isSaving).toBe(false);
  });

  it.each([
    [{ ok: false, error: { message: "" } }, false, "Failed to save settings"],
    [{ ok: false, error: { message: "Duplicate name" } }, false, "Duplicate name"],
    [new Error("Network unavailable"), true, "Failed to save settings"],
  ])("keeps settings available after saving fails (%j)", async (response, rejected, expected) => {
    if (rejected) mockUpdateKnowledgebase.mockRejectedValueOnce(response);
    else mockUpdateKnowledgebase.mockResolvedValueOnce(response);
    const saved = vi.fn();
    const { result } = renderHook(() => useKnowledgebaseSettings(makeKb(), saved));
    await act(() => result.current.handleSaveSettings());
    expect(mockToast.error).toHaveBeenCalledWith(expected);
    expect(saved).not.toHaveBeenCalled();
    expect(result.current.isSaving).toBe(false);
  });
});
