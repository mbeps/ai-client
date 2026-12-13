import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useChatAttachments } from "@/components/chat/input/use-chat-attachments";
import * as processAtt from "@/lib/attachments/process-attachment";

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
  },
}));

describe("useChatAttachments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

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
});
