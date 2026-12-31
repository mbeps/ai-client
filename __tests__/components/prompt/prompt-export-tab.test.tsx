import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PromptExportTab } from "@/components/prompt/prompt-export-tab";
import { exportEntityToJson } from "@/lib/data-transfer/export-entity";

vi.mock("@/lib/data-transfer/export-entity", () => ({
  exportEntityToJson: vi.fn(),
}));

it.each([true, false])("exports only the current prompt and releases the button after result %s", async (result) => {
  const pending = Promise.withResolvers<boolean>();
  vi.mocked(exportEntityToJson).mockClear().mockReturnValueOnce(pending.promise);
  render(<PromptExportTab promptId="prompt-1" promptTitle="Release notes" />);
  const button = screen.getByRole("button", { name: "Download JSON" });
  fireEvent.click(button);
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(exportEntityToJson).toHaveBeenCalledExactlyOnceWith(
    { sections: ["prompts"], filters: { promptIds: ["prompt-1"] } },
    "prompt",
    "Release notes",
  );
  await act(async () => pending.resolve(result));
  expect(button).toBeEnabled();
});
