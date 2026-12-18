import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LanguagePairToolbar } from "@/components/workflows/translation/language-pair-toolbar";
import { LANGUAGES } from "@/config/languages";

const auto = LANGUAGES[0];
const english = LANGUAGES.find(({ value }) => value === "en")!;
const french = LANGUAGES.find(({ value }) => value === "fr")!;

describe("LanguagePairToolbar", () => {
  it("can pick either language, excludes auto-detect from targets, and allows swapping explicit languages", async () => {
    const user = userEvent.setup();
    const props = {
      sourceLang: auto,
      sourceLangValue: auto.value,
      targetLang: english,
      onSourceLangChange: vi.fn(),
      onTargetLangChange: vi.fn(),
      onSwapLanguages: vi.fn(),
    };
    const { rerender } = render(
      <TooltipProvider>
        <LanguagePairToolbar {...props} />
      </TooltipProvider>,
    );
    const swap = screen.getByRole("button", { name: "Swap languages" });
    expect(swap).toBeDisabled();
    const source = screen.getByPlaceholderText(auto.label);
    await user.click(source);
    await user.keyboard("{ArrowDown}");
    await user.click(await screen.findByRole("option", { name: french.label }));
    expect(props.onSourceLangChange).toHaveBeenCalledWith(french.value);

    rerender(
      <TooltipProvider>
        <LanguagePairToolbar
          {...props}
          sourceLang={french}
          sourceLangValue={french.value}
        />
      </TooltipProvider>,
    );
    const target = screen.getByPlaceholderText(english.label);
    await user.click(target);
    await user.keyboard("{ArrowDown}");
    expect(
      await screen.findByRole("option", { name: french.label }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: auto.label }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: french.label }));
    expect(props.onTargetLangChange).toHaveBeenCalledWith(french.value);
    await user.click(swap);
    expect(props.onSwapLanguages).toHaveBeenCalledOnce();
  });
});
