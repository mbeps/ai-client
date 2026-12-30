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
vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: () => ({ loadingResources: [] }),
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
});

describe("knowledgebase document lifecycle", () => {
  const file = new File(["Reference text"], "reference.txt", { type: "text/plain" });

  beforeEach(() => {
    vi.resetAllMocks();
    mockUseRagConfig.mockReturnValue({ ragMode: "hybrid", requiresEmbedding: true });
    mockUseUserModels.mockReturnValue({ models: [], isLoading: false });
    mockUseEntityOptions.mockReturnValue({});
    mockGetUserSettings.mockResolvedValue({ ok: true, value: {} });
    mockGetKnowledgebase.mockImplementation(async (id: string) => ({ ok: true, value: makeKb({ id }) }));
    mockListDocuments.mockResolvedValue({ ok: true, value: [] });
  });

  it("replaces an optimistic upload row with the persisted document and queues ingestion", async () => {
    const pending = Promise.withResolvers<{ ok: true; value: KbDocumentRow }>();
    const uploaded = makeDoc({ name: file.name, status: "pending" });
    mockUploadKbDocument.mockReturnValue(pending.promise);
    mockIngestKbDocument.mockResolvedValue({ ok: true, value: undefined });
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(async () => {});
    let upload: Promise<void> | undefined;
    await act(async () => { upload = result.current.docs.handleUploadFile(file); });
    expect(result.current.docs.displayDocuments).toEqual([
      expect.objectContaining({ name: file.name, status: "pending", ingestSteps: expect.objectContaining({ uploading: { status: "loading" } }) }),
    ]);
    const payload = mockUploadKbDocument.mock.calls[0][0] as FormData;
    expect(payload.get("kbId")).toBe("kb-1");
    expect(payload.get("file")).toEqual(file);
    await act(async () => {
      pending.resolve({ ok: true, value: uploaded });
      await upload;
    });
    expect(result.current.docs.displayDocuments).toEqual([uploaded]);
    expect(mockIngestKbDocument).toHaveBeenCalledExactlyOnceWith(uploaded.id);
    expect(mockToast.success).toHaveBeenCalledWith('"reference.txt" uploaded and queued for processing');
    act(() => result.current.docs.handleDeleted(uploaded.id));
    expect(result.current.docs.displayDocuments).toEqual([]);
  });

  it.each(["Ingest denied", ""])("retains a failed row when ingestion returns %j", async (message) => {
    mockUploadKbDocument.mockResolvedValue({ ok: true, value: makeDoc({ status: "pending" }) });
    mockIngestKbDocument.mockResolvedValue({ ok: false, error: { code: "NOT_FOUND", message } });
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(async () => result.current.docs.handleUploadFile(file));
    expect(result.current.docs.displayDocuments).toEqual([
      expect.objectContaining({ id: "doc-1", status: "failed", statusMessage: message || "Ingestion failed" }),
    ]);
    expect(mockToast.success).not.toHaveBeenCalled();
  });

  it.each([
    [{ ok: false, error: { message: "Storage quota exceeded" } }, "Storage quota exceeded"],
    [{ ok: false, error: { message: "" } }, "Upload failed"],
  ])("removes the optimistic row after an upload failure", async (response, message) => {
    mockUploadKbDocument.mockResolvedValue(response);
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(async () => result.current.docs.handleUploadFile(file));
    expect(result.current.docs.displayDocuments).toEqual([]);
    expect(mockToast.error).toHaveBeenCalledWith(message);
    expect(mockIngestKbDocument).not.toHaveBeenCalled();
  });

  it("does not queue ingestion for a response from a knowledgebase the user has left", async () => {
    const pending = Promise.withResolvers<{ ok: true; value: KbDocumentRow }>();
    mockUploadKbDocument.mockReturnValue(pending.promise);
    const { result, rerender } = renderHook(({ id }) => useKnowledgebasePageState(id), { initialProps: { id: "kb-1" } });
    let upload: Promise<void> | undefined;
    await act(async () => { upload = result.current.docs.handleUploadFile(file); });
    rerender({ id: "kb-2" });
    await act(async () => {
      pending.resolve({ ok: true, value: makeDoc() });
      await upload;
    });
    expect(result.current.kb?.id).toBe("kb-2");
    expect(result.current.docs.displayDocuments).toEqual([]);
    expect(mockIngestKbDocument).not.toHaveBeenCalled();
  });

  it("does not reindex while already indexing and surfaces an action failure", async () => {
    mockGetKnowledgebase.mockResolvedValueOnce({ ok: true, value: makeKb({ indexStatus: "indexing" }) });
    const { result } = renderHook(() => useKnowledgebasePageState("kb-1"));
    await act(async () => {});
    await act(async () => result.current.handleReindex());
    expect(mockReindexKnowledgebase).not.toHaveBeenCalled();
    await act(async () => result.current.fetchKb());
    mockReindexKnowledgebase.mockResolvedValueOnce({ ok: false, error: { message: "" } });
    await act(async () => result.current.handleReindex());
    expect(mockToast.error).toHaveBeenCalledWith("Failed to start re-indexing");
    expect(mockToast.success).not.toHaveBeenCalled();
  });
});

describe("knowledgebase settings", () => {
  beforeEach(() => vi.resetAllMocks());

  it("keeps unsaved edits through refresh and resets the form when switching knowledgebases", () => {
    const { result, rerender } = renderHook(({ kb }) => useKnowledgebaseSettings(kb, vi.fn()), {
      initialProps: { kb: makeKb() },
    });
    act(() => result.current.setName("Unsaved draft"));
    rerender({ kb: makeKb({ name: "Server refresh" }) });
    expect(result.current.name).toBe("Unsaved draft");
    rerender({ kb: makeKb({ id: "kb-2", name: "Other KB", description: null }) });
    expect(result.current.name).toBe("Other KB");
    expect(result.current.description).toBe("");
  });

  it.each(["owner", "editor"] as const)("sends owner-only settings only for the %s policy", async (role) => {
    mockUpdateKnowledgebase.mockResolvedValue({ ok: true, value: undefined });
    const saved = vi.fn();
    const kb = {
      ...makeKb(),
      access: role === "owner" ? undefined : { role, ownerId: "owner", ownerName: "Owner" },
    };
    const { result } = renderHook(() => useKnowledgebaseSettings(kb, saved));
    act(() => {
      result.current.setName("New title");
      result.current.setDescription("New description");
      result.current.setMetadataModelId("new-model");
    });
    await act(async () => result.current.handleSaveSettings());
    expect(mockUpdateKnowledgebase).toHaveBeenCalledExactlyOnceWith("kb-1", {
      name: "New title", description: "New description",
      ...(role === "owner" ? { metadataModelId: "new-model" } : {}),
    });
    expect(saved).toHaveBeenCalledOnce();
    expect(result.current.isSaving).toBe(false);
  });

  it("does not refresh after a failed save, and keeps edits for retry", async () => {
    mockUpdateKnowledgebase.mockResolvedValueOnce({ ok: false, error: { message: "Name unavailable" } });
    mockUpdateKnowledgebase.mockRejectedValueOnce(new Error("Offline"));
    const saved = vi.fn();
    const { result } = renderHook(() => useKnowledgebaseSettings(makeKb(), saved));
    act(() => result.current.setName("New title"));
    await act(async () => result.current.handleSaveSettings());
    expect(mockToast.error).toHaveBeenLastCalledWith("Name unavailable");
    await act(async () => result.current.handleSaveSettings());
    expect(mockToast.error).toHaveBeenLastCalledWith("Failed to save settings");
    expect(saved).not.toHaveBeenCalled();
    expect(result.current.name).toBe("New title");
    expect(result.current.isSaving).toBe(false);
  });
});
