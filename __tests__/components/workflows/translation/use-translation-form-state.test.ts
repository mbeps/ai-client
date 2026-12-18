import { act, renderHook } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { describe, expect, it, vi } from "vitest";
import { useTranslationFormState } from "@/components/workflows/translation/use-translation-form-state";
import { LANGUAGES } from "@/config/languages";
import type { Attachment } from "@/types/attachment/attachment";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

describe("useTranslationFormState", () => {
  it("falls back to the default languages when a saved selection is no longer listed", () => {
    const { result } = renderHook(useTranslationFormState);
    act(() => {
      result.current.setSourceLangValue("removed-source");
      result.current.setTargetLangValue("removed-target");
    });
    expect(result.current.sourceLang).toEqual(LANGUAGES[0]);
    expect(result.current.targetLang).toEqual(LANGUAGES[1]);
  });

  it("can remove an attachment without clearing text and reset both when asked", () => {
    const attachment: Attachment = {
      id: "note",
      type: "document",
      name: "note.txt",
      mimeType: "text/plain",
      size: 5,
      dataUrl: "data:text/plain;base64,SGVsbG8=",
    };
    const { result } = renderHook(useTranslationFormState);
    act(() => {
      result.current.setSourceText("Hello");
      result.current.setTranslatedText("Bonjour");
      result.current.setAttachment(attachment);
    });
    act(() => result.current.removeAttachment());
    expect(result.current.attachment).toBeNull();
    expect(result.current.sourceText).toBe("Hello");
    expect(result.current.translatedText).toBe("Bonjour");
    act(() => result.current.setAttachment(attachment));
    act(() => result.current.handleReset());
    expect(result.current.attachment).toBeNull();
    expect(result.current.sourceText).toBe("");
    expect(result.current.translatedText).toBe("");
  });

  it("skips empty copies, renews copy feedback, and clears its timer when unmounted", async () => {
    userEvent.setup();
    const clipboard = vi.spyOn(navigator.clipboard, "writeText");
    vi.useFakeTimers();
    try {
      const { result, unmount } = renderHook(useTranslationFormState);
      await act(() => result.current.handleCopy());
      expect(clipboard).not.toHaveBeenCalled();
      act(() => result.current.setTranslatedText("Bonjour"));
      await act(() => result.current.handleCopy());
      expect(clipboard).toHaveBeenLastCalledWith("Bonjour");
      expect(toast.success).toHaveBeenCalledWith("Copied to clipboard");
      expect(result.current.isCopied).toBe(true);
      await act(() => vi.advanceTimersByTimeAsync(1000));
      await act(() => result.current.handleCopy());
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(result.current.isCopied).toBe(true);
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(result.current.isCopied).toBe(false);
      await act(() => result.current.handleCopy());
      const timerCount = vi.getTimerCount();
      unmount();
      expect(vi.getTimerCount()).toBe(timerCount - 1);
    } finally {
      vi.useRealTimers();
      clipboard.mockRestore();
    }
  });

  it("reports clipboard failures without showing copy success", async () => {
    userEvent.setup();
    const clipboard = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("Clipboard unavailable"));
    try {
      const { result } = renderHook(useTranslationFormState);
      act(() => result.current.setTranslatedText("Bonjour"));
      await act(() => result.current.handleCopy());
      expect(toast.error).toHaveBeenCalledWith("Failed to copy translation");
      expect(result.current.isCopied).toBe(false);
    } finally {
      clipboard.mockRestore();
    }
  });
});
