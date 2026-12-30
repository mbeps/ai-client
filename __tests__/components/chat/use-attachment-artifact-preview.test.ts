import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAttachmentArtifact } from "@/actions/attachments/get-attachment-artifact";
import { useAttachmentArtifactPreview } from "@/components/chat/use-attachment-artifact-preview";
import { clearHydrationState } from "@/lib/store/hydrated-resources";
import type { ArtifactData } from "@/types/artifact/artifact-data";

vi.mock("@/actions/attachments/get-attachment-artifact", () => ({
  getAttachmentArtifact: vi.fn(),
}));

const spreadsheet: ArtifactData = {
  id: "art-1", title: "Summary", type: "spreadsheet", content: "", attachmentId: "file-1",
};
const other = { ...spreadsheet, id: "art-2", attachmentId: "file-2" };
const load = vi.mocked(getAttachmentArtifact);
type Response = Awaited<ReturnType<typeof getAttachmentArtifact>>;

function success(content: string): Response {
  return { ok: true, value: { id: "file", title: "Spreadsheet", type: "spreadsheet", content } };
}

function renderPreview(artifact: ArtifactData | null = spreadsheet, open = true) {
  return renderHook(
    ({ artifact, open }) => useAttachmentArtifactPreview(artifact, open),
    { initialProps: { artifact, open } },
  );
}

beforeEach(() => {
  load.mockReset();
  clearHydrationState();
});

describe("useAttachmentArtifactPreview", () => {
  it("fetches only an open attachment without inline content and reuses the cached preview", async () => {
    const { result, rerender } = renderPreview(null, false);
    expect(result.current).toEqual({ resolvedArtifactContent: "", isAttachmentLoading: false, attachmentLoadError: undefined });
    rerender({ artifact: spreadsheet, open: false });
    expect(load).not.toHaveBeenCalled();
    rerender({ artifact: { ...spreadsheet, content: "Embedded" }, open: true });
    expect(load).not.toHaveBeenCalled();
    expect(result.current.resolvedArtifactContent).toBe("Embedded");

    const pending = Promise.withResolvers<Response>();
    load.mockReturnValueOnce(pending.promise);
    rerender({ artifact: spreadsheet, open: true });
    expect(load).toHaveBeenCalledExactlyOnceWith("file-1");
    expect(result.current.isAttachmentLoading).toBe(true);
    await act(async () => pending.resolve(success("Spreadsheet JSON")));
    expect(result.current.resolvedArtifactContent).toBe("Spreadsheet JSON");
    expect(result.current.isAttachmentLoading).toBe(false);
    rerender({ artifact: spreadsheet, open: false });
    rerender({ artifact: spreadsheet, open: true });
    expect(result.current.resolvedArtifactContent).toBe("Spreadsheet JSON");
    expect(load).toHaveBeenCalledOnce();
  });

  it.each([
    ["Preview is too large", "Preview is too large"],
    ["", "Failed to load preview"],
  ])("exposes a typed preview failure (%j)", async (message, displayed) => {
    load.mockResolvedValueOnce({ ok: false, error: { code: "NOT_FOUND", message } });
    const { result } = renderPreview();
    await waitFor(() => expect(result.current.attachmentLoadError).toBe(displayed));
    expect(result.current.resolvedArtifactContent).toBe("");
    expect(result.current.isAttachmentLoading).toBe(false);
  });

  it("does not start a duplicate request when the same attachment is reopened before it settles", async () => {
    const pending = Promise.withResolvers<Response>();
    load.mockReturnValueOnce(pending.promise);
    const { rerender } = renderPreview();
    rerender({ artifact: spreadsheet, open: false });
    rerender({ artifact: spreadsheet, open: true });
    expect(load).toHaveBeenCalledExactlyOnceWith("file-1");
    await act(async () => pending.resolve(success("Original request")));
  });

  it("reports a rejected preview request without leaving the loading state active", async () => {
    load.mockRejectedValueOnce(new Error("Offline"));
    const { result } = renderPreview();
    await waitFor(() => expect(result.current.attachmentLoadError).toBe("Failed to load preview"));
    expect(result.current.isAttachmentLoading).toBe(false);
  });

  it("ignores a preview that resolves after the user switches attachments", async () => {
    const old = Promise.withResolvers<Response>();
    load.mockReturnValueOnce(old.promise).mockResolvedValueOnce(success("Next preview"));
    const { result, rerender } = renderPreview();
    rerender({ artifact: other, open: true });
    await waitFor(() => expect(result.current.resolvedArtifactContent).toBe("Next preview"));
    await act(async () => old.resolve(success("Stale preview")));
    expect(result.current.resolvedArtifactContent).toBe("Next preview");

    load.mockResolvedValueOnce(success("Reloaded"));
    rerender({ artifact: spreadsheet, open: true });
    await waitFor(() => expect(result.current.resolvedArtifactContent).toBe("Reloaded"));
    expect(load.mock.calls).toEqual([["file-1"], ["file-2"], ["file-1"]]);
  });

  it.each(["resolve", "reject"] as const)("discards a previous hydration epoch's %s", async (settle) => {
    const old = Promise.withResolvers<Response>();
    load.mockReturnValueOnce(old.promise);
    const { result, rerender } = renderPreview();
    clearHydrationState();
    await act(async () => {
      if (settle === "resolve") old.resolve(success("Previous user"));
      else old.reject(new Error("Old request failed"));
    });
    expect(result.current.resolvedArtifactContent).toBe("");
    expect(result.current.attachmentLoadError).toBeUndefined();

    load.mockResolvedValueOnce(success("New user"));
    rerender({ artifact: other, open: true });
    await waitFor(() => expect(result.current.resolvedArtifactContent).toBe("New user"));
  });
});
