import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { exportData } from "@/actions/data-transfer/export-data";
import { exportEntityToJson } from "@/lib/data-transfer/export-entity";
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

describe("lib/data-transfer/export-entity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.URL.createObjectURL = vi.fn(() => "blob:entity-url");
    globalThis.URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  it("downloads JSON and returns true on success", async () => {
    vi.mocked(exportData).mockResolvedValueOnce({
      ok: true,
      value: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: new Date().toISOString(),
        chats: [],
      },
    } as never);

    const ok = await exportEntityToJson(
      { sections: ["chats"], filters: { chatIds: ["c1"] } },
      "chat",
      "My Chat",
    );

    expect(ok).toBe(true);
    expect(exportData).toHaveBeenCalledWith({
      sections: ["chats"],
      filters: { chatIds: ["c1"] },
    });
    expect(toast.success).toHaveBeenCalledWith("Exported chat-my-chat.json");
  });

  it("toasts error and returns false when action fails or throws", async () => {
    vi.mocked(exportData).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "" },
    } as never);

    expect(
      await exportEntityToJson({ sections: ["projects"] }, "project"),
    ).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Failed to export data");

    vi.mocked(exportData).mockRejectedValueOnce(new Error("Network error"));
    expect(
      await exportEntityToJson({ sections: ["projects"] }, "project"),
    ).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Network error");

    vi.mocked(exportData).mockRejectedValueOnce("non-error");
    expect(
      await exportEntityToJson({ sections: ["projects"] }, "project"),
    ).toBe(false);
    expect(toast.error).toHaveBeenLastCalledWith("Failed to export data");
  });
});
