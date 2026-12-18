import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TranslationWorkflowPage from "@/app/(main)/translation/page";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useTranslationWorkflow } from "@/components/workflows/translation/use-translation-workflow";
import { LANGUAGES } from "@/config/languages";

vi.mock("@/components/workflows/translation/use-translation-workflow", () => ({
  useTranslationWorkflow: vi.fn(),
}));
vi.mock("@/components/shared/model-selector", () => ({
  ModelSelector: () => <span>Model picker</span>,
}));
vi.mock("@/components/chat/input/reasoning-effort-selector", () => ({
  ReasoningEffortSelector: ({ disabled }: { disabled: boolean }) => (
    <button disabled={disabled}>Reasoning effort</button>
  ),
}));

const state = {
  sourceLang: LANGUAGES[0],
  targetLang: LANGUAGES[1],
  sourceLangValue: LANGUAGES[0].value,
  sourceText: "Hello",
  translatedText: "",
  isLoading: false,
  handleTranslate: vi.fn(),
  canTranslate: true,
  setSourceText: vi.fn(),
  fileInputRef: { current: null },
} as Partial<ReturnType<typeof useTranslationWorkflow>>;

describe("Translation page", () => {
  it("offers the Translate action after a model and input are available", () => {
    vi.mocked(useTranslationWorkflow).mockReturnValue(
      state as ReturnType<typeof useTranslationWorkflow>,
    );
    render(
      <TooltipProvider>
        <TranslationWorkflowPage />
      </TooltipProvider>,
    );
    expect(
      screen.getByRole("heading", { name: "Translation" }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByDisplayValue("Hello"), {
      target: { value: "New text" },
    });
    expect(state.setSourceText).toHaveBeenCalledWith("New text");
    fireEvent.click(
      screen.getByRole("button", { name: "Translate", exact: true }),
    );
    expect(state.handleTranslate).toHaveBeenCalledOnce();
  });

  it("disables submission while translating and shows missing-model guidance", () => {
    vi.mocked(useTranslationWorkflow).mockReturnValue({
      ...state,
      isLoading: true,
      supportsReasoningEffort: true,
      hasNoModels: true,
      canTranslate: false,
    } as ReturnType<typeof useTranslationWorkflow>);
    render(
      <TooltipProvider>
        <TranslationWorkflowPage />
      </TooltipProvider>,
    );
    expect(
      screen.getByRole("button", { name: "Translating..." }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Reasoning effort" }),
    ).toBeDisabled();
    expect(screen.getByText(/No AI models configured/)).toBeInTheDocument();
  });
});
