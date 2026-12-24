import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { exportData } from "@/actions/data-transfer/export-data";
import { exportChatToMarkdown } from "@/lib/data-transfer/export-chat-markdown";
import { DATA_TRANSFER_FORMAT } from "@/schemas/data-transfer/data-transfer";

vi.mock("@/actions/data-transfer/export-data", () => ({
  exportData: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("lib/data-transfer/export-chat-markdown", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.URL.createObjectURL = vi.fn(() => "blob:md-url");
    globalThis.URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  it("exports the active branch using currentLeafId as Markdown", async () => {
    vi.mocked(exportData).mockResolvedValueOnce({
      ok: true,
      value: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: new Date().toISOString(),
        chats: [
          {
            id: "c1",
            title: "Architecture Chat",
            currentLeafId: "m2",
            messages: [
              { id: "m0", role: "system", content: "Be concise.", parentId: null },
              { id: "m1", role: "user", content: "Hello", parentId: "m0" },
              { id: "m2", role: "assistant", content: "Hi there!", parentId: "m1" },
              { id: "m3", role: "assistant", content: "Other branch", parentId: "m1" },
            ],
          },
        ],
      },
    } as never);

    const ok = await exportChatToMarkdown("c1", "Architecture Chat");

    expect(ok).toBe(true);
    expect(exportData).toHaveBeenCalledWith({
      sections: ["chats"],
      filters: { chatIds: ["c1"] },
    });
    const blob = vi.mocked(globalThis.URL.createObjectURL).mock
      .calls[0][0] as Blob;
    expect(blob.type).toBe("text/markdown;charset=utf-8");
    expect(await blob.text()).toBe(
      "# Architecture Chat\n\n## System\n\nBe concise.\n\n## User\n\nHello\n\n## Assistant\n\nHi there!\n",
    );
    expect(toast.success).toHaveBeenCalledWith(
      "Exported chat-architecture-chat.md",
    );
  });

  it("falls back to the last message when currentLeafId is missing and uses exported title when label is omitted", async () => {
    vi.mocked(exportData).mockResolvedValueOnce({
      ok: true,
      value: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: new Date().toISOString(),
        chats: [
          {
            id: "c2",
            title: "Fallback Title",
            currentLeafId: "missing-leaf",
            messages: [
              { id: "m1", role: "user", content: "Prompt", parentId: null },
              { id: "m2", role: "assistant", content: "Reply", parentId: "m1" },
            ],
          },
        ],
      },
    } as never);

    const ok = await exportChatToMarkdown("c2");

    expect(ok).toBe(true);
    const blob = vi.mocked(globalThis.URL.createObjectURL).mock
      .calls[0][0] as Blob;
    expect(await blob.text()).toBe(
      "# Fallback Title\n\n## User\n\nPrompt\n\n## Assistant\n\nReply\n",
    );
    expect(toast.success).toHaveBeenCalledWith(
      "Exported chat-fallback-title.md",
    );
  });

  it("handles cyclic parentId links, missing parent references, and empty chats", async () => {
    vi.mocked(exportData).mockResolvedValueOnce({
      ok: true,
      value: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: new Date().toISOString(),
        chats: [
          {
            id: "c3",
            title: "Cyclic",
            currentLeafId: "m2",
            messages: [
              { id: "m1", role: "user", content: "A", parentId: "m2" },
              { id: "m2", role: "assistant", content: "B", parentId: "m1" },
            ],
          },
        ],
      },
    } as never);

    expect(await exportChatToMarkdown("c3")).toBe(true);
    let blob = vi.mocked(globalThis.URL.createObjectURL).mock
      .calls[0][0] as Blob;
    expect(await blob.text()).toBe(
      "# Cyclic\n\n## User\n\nA\n\n## Assistant\n\nB\n",
    );

    vi.mocked(exportData).mockResolvedValueOnce({
      ok: true,
      value: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: new Date().toISOString(),
        chats: [
          {
            id: "c4",
            title: "Orphan",
            currentLeafId: "m1",
            messages: [
              { id: "m1", role: "user", content: "Alone", parentId: "missing" },
            ],
          },
        ],
      },
    } as never);

    expect(await exportChatToMarkdown("c4")).toBe(true);
    blob = vi.mocked(globalThis.URL.createObjectURL).mock.calls[1][0] as Blob;
    expect(await blob.text()).toBe("# Orphan\n\n## User\n\nAlone\n");

    vi.mocked(exportData).mockResolvedValueOnce({
      ok: true,
      value: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: new Date().toISOString(),
        chats: [
          {
            id: "c5",
            title: "Empty",
          },
        ],
      },
    } as never);

    expect(await exportChatToMarkdown("c5")).toBe(true);
    blob = vi.mocked(globalThis.URL.createObjectURL).mock.calls[2][0] as Blob;
    expect(await blob.text()).toBe("# Empty\n");
  });

  it("toasts error and returns false when chat is missing, action fails, or throws", async () => {
    vi.mocked(exportData).mockResolvedValueOnce({
      ok: true,
      value: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: new Date().toISOString(),
        chats: [],
      },
    } as never);
    expect(await exportChatToMarkdown("missing")).toBe(false);
    expect(toast.error).toHaveBeenLastCalledWith("Chat not found");

    vi.mocked(exportData).mockResolvedValueOnce({
      ok: true,
      value: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: new Date().toISOString(),
      },
    } as never);
    expect(await exportChatToMarkdown("missing-arr")).toBe(false);
    expect(toast.error).toHaveBeenLastCalledWith("Chat not found");

    vi.mocked(exportData).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Server failure" },
    } as never);
    expect(await exportChatToMarkdown("c1")).toBe(false);
    expect(toast.error).toHaveBeenLastCalledWith("Server failure");

    vi.mocked(exportData).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "" },
    } as never);
    expect(await exportChatToMarkdown("c1")).toBe(false);
    expect(toast.error).toHaveBeenLastCalledWith("Failed to export chat");

    vi.mocked(exportData).mockRejectedValueOnce(new Error("Network error"));
    expect(await exportChatToMarkdown("c1")).toBe(false);
    expect(toast.error).toHaveBeenLastCalledWith("Network error");

    vi.mocked(exportData).mockRejectedValueOnce("non-error");
    expect(await exportChatToMarkdown("c1")).toBe(false);
    expect(toast.error).toHaveBeenLastCalledWith("Failed to export chat");
  });
});
