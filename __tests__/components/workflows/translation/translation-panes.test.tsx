import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TranslationSourcePane, type TranslationSourcePaneProps } from "@/components/workflows/translation/translation-source-pane";
import { TranslationTargetPane } from "@/components/workflows/translation/translation-target-pane";
import type { Attachment } from "@/types/attachment/attachment";

function sourceProps(): TranslationSourcePaneProps {
  return {
    sourceText: "",
    onSourceTextChange: vi.fn(),
    attachment: null,
    onRemoveAttachment: vi.fn(),
    isVisionModel: false,
    isExtracting: false,
    fileInputRef: createRef<HTMLInputElement>(),
    onFileSelect: vi.fn(),
    onReset: vi.fn(),
  };
}

const image: Attachment = {
  id: "image-1",
  type: "image",
  name: "label.png",
  mimeType: "image/png",
  size: 10,
  dataUrl: "data:image/png;base64,abc",
};

describe("Translation panes dark mode surface parity", () => {
  it("uses bg-transparent and dark:bg-transparent on source and target textareas", () => {
    render(
      <TooltipProvider>
        <TranslationSourcePane {...sourceProps()} />
        <TranslationTargetPane
          translatedText=""
          isLoading={false}
          isCopied={false}
          onCopy={vi.fn()}
        />
      </TooltipProvider>,
    );

    const sourceTextarea = screen.getByPlaceholderText(
      "Type or paste text to translate...",
    );
    const targetTextarea = screen.getByPlaceholderText("Translation...");

    expect(sourceTextarea).toHaveClass("bg-transparent", "dark:bg-transparent");
    expect(sourceTextarea).toHaveAttribute("maxLength", "5000");
    expect(targetTextarea).toHaveClass("bg-transparent", "dark:bg-transparent");
  });
});

describe("Translation pane interactions", () => {
  it("opens the file picker, reports the selected file, and limits pasted text", async () => {
    const user = userEvent.setup();
    const props = sourceProps();
    const { rerender } = render(
      <TooltipProvider><TranslationSourcePane {...props} /></TooltipProvider>,
    );
    const input = props.fileInputRef.current!;
    const openPicker = vi.spyOn(input, "click");
    const attach = screen.getByRole("button", { name: "Attach file" });
    await user.click(attach);
    expect(openPicker).toHaveBeenCalledOnce();
    openPicker.mockRestore();

    const file = new File(["Bonjour"], "note.txt", { type: "text/plain" });
    await user.upload(input, file);
    expect(props.onFileSelect).toHaveBeenCalledOnce();
    expect(input.files?.[0]).toBe(file);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "x".repeat(5500) } });
    expect(props.onSourceTextChange).toHaveBeenCalledWith("x".repeat(5000));

    rerender(
      <TooltipProvider><TranslationSourcePane {...props} isExtracting /></TooltipProvider>,
    );
    expect(attach).toBeDisabled();
    expect(screen.getByRole("textbox")).toBeDisabled();
  });

  it.each([
    [image, false, true],
    [image, true, false],
    [{ ...image, type: "document", name: "label.pdf", mimeType: "application/pdf" } as const, false, false],
  ] as const)("shows the attachment and any vision warning (%j, vision=%s)", async (attachment, isVisionModel, warning) => {
    const user = userEvent.setup();
    const props = sourceProps();
    render(
      <TooltipProvider>
        <TranslationSourcePane {...props} attachment={attachment} isVisionModel={isVisionModel} />
      </TooltipProvider>,
    );
    expect(screen.getByText(attachment.name)).toBeInTheDocument();
    expect(Boolean(screen.queryByRole("img", { name: "Preview" }))).toBe(attachment.type === "image");
    expect(Boolean(screen.queryByText(/might not support vision/i))).toBe(warning);
    expect(screen.getByRole("button", { name: "Attach file" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Remove attachment" }));
    await user.click(screen.getByRole("button", { name: "Reset text" }));
    expect(props.onRemoveAttachment).toHaveBeenCalledOnce();
    expect(props.onReset).toHaveBeenCalledOnce();
  });

  it("keeps streaming output read-only and copies it once available", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn();
    const { rerender } = render(
      <TooltipProvider>
        <TranslationTargetPane translatedText="" isLoading isCopied={false} onCopy={onCopy} />
      </TooltipProvider>,
    );
    expect(screen.getByPlaceholderText("Translating...")).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Copy translation" })).not.toBeInTheDocument();
    rerender(
      <TooltipProvider>
        <TranslationTargetPane translatedText="Bonjour" isLoading={false} isCopied={false} onCopy={onCopy} />
      </TooltipProvider>,
    );
    expect(screen.getByDisplayValue("Bonjour")).toHaveAttribute("readonly");
    const button = screen.getByRole("button", { name: "Copy translation" });
    await user.click(button);
    expect(onCopy).toHaveBeenCalledOnce();
    rerender(
      <TooltipProvider>
        <TranslationTargetPane translatedText="Bonjour" isLoading={false} isCopied onCopy={onCopy} />
      </TooltipProvider>,
    );
    expect(button.firstElementChild).toHaveClass("lucide-check");
  });
});
