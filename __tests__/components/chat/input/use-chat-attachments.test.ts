import { act, renderHook } from "@testing-library/react";
import type { ChangeEvent, DragEvent } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useChatAttachments } from "@/components/chat/input/use-chat-attachments";
import * as processAtt from "@/lib/attachments/process-attachment";
import type { Attachment } from "@/types/attachment/attachment";

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
  },
}));

describe("useChatAttachments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => vi.restoreAllMocks());

  it("does not trigger onVisionUnsupported for .bmp or .ico files with empty MIME type", async () => {
    const onVisionUnsupported = vi.fn();
    vi.spyOn(processAtt, "processAttachment").mockRejectedValue(
      new Error("Unsupported"),
    );

    const { result } = renderHook(() =>
      useChatAttachments({
        supportsVision: false,
        onVisionUnsupported,
      }),
    );

    await act(async () => {
      await result.current.addFiles([
        new File(["bmp"], "icon.bmp", { type: "" }),
        new File(["ico"], "favicon.ico", { type: "" }),
      ]);
    });

    expect(onVisionUnsupported).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.addFiles([
        new File(["png"], "photo.png", { type: "" }),
      ]);
    });

    expect(onVisionUnsupported).toHaveBeenCalledTimes(1);
  });

  it("passes existing and newly staged attachments into processing, then supports removal and clearing", async () => {
    const existing: Attachment = {
      id: "existing", name: "old.txt", dataUrl: "data:text/plain;base64,b2xk", mimeType: "text/plain", size: 3, type: "document",
    };
    const image: Attachment = { ...existing, id: "image", name: "image.png", mimeType: "image/png", type: "image" };
    const added: Attachment = { ...existing, id: "added", name: "new.txt" };
    const process = vi.spyOn(processAtt, "processAttachment")
      .mockResolvedValueOnce(image).mockResolvedValueOnce(added);
    const onVisionUnsupported = vi.fn();
    const { result } = renderHook(() => useChatAttachments({
      initialAttachments: [existing], supportsVision: true, onVisionUnsupported,
    }));
    const first = new File(["img"], "image.png", { type: "image/png" });
    const second = new File(["new"], "new.txt", { type: "text/plain" });
    await act(() => result.current.addFiles([first, second]));
    expect(process.mock.calls).toEqual([[first, [existing]], [second, [existing, image]]]);
    expect(onVisionUnsupported).not.toHaveBeenCalled();
    expect(result.current.attachments).toEqual([existing, image, added]);
    act(() => result.current.removeAttachment(image.id));
    expect(result.current.attachments).toEqual([existing, added]);
    act(() => result.current.clearAttachments());
    expect(result.current.attachments).toEqual([]);
  });

  it("clears the native file input and ignores a drop without files", async () => {
    const process = vi.spyOn(processAtt, "processAttachment").mockRejectedValue("Unreadable");
    const { result } = renderHook(() => useChatAttachments({ supportsVision: true, onVisionUnsupported: vi.fn() }));
    const file = new File(["raw"], "report.txt");
    const cancelled = { target: { files: null, value: "existing" } };
    const selected = { target: { files: [file], value: "selected" } };
    await act(async () => {
      result.current.handleFileInputChange(cancelled as unknown as ChangeEvent<HTMLInputElement>);
      result.current.handleFileInputChange(selected as unknown as ChangeEvent<HTMLInputElement>);
    });
    expect([cancelled.target.value, selected.target.value]).toEqual(["", ""]);
    expect(process).toHaveBeenCalledOnce();
    expect(toast.error).toHaveBeenCalledWith("Failed to process file");
    const preventDefault = vi.fn();
    const event = (files: File[]) => ({ dataTransfer: { files }, preventDefault }) as unknown as DragEvent;
    act(() => result.current.handleDragOver(event([])));
    expect(result.current.isDragging).toBe(true);
    act(() => result.current.handleDragLeave(event([])));
    expect(result.current.isDragging).toBe(false);
    act(() => result.current.handleDragOver(event([])));
    act(() => result.current.handleDrop(event([])));
    expect(result.current.isDragging).toBe(false);
    expect(process).toHaveBeenCalledOnce();
    await act(async () => result.current.handleDrop(event([file])));
    expect(process).toHaveBeenCalledTimes(2);
    expect(preventDefault).toHaveBeenCalledTimes(5);
  });
});
