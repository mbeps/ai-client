import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const contextCellRender = vi.hoisted(() => vi.fn());
vi.mock("@/components/settings/providers/model-table/model-context-cell", () => ({
  ModelContextCell: () => {
    contextCellRender();
    return <span>ctx</span>;
  },
}));
vi.mock("@/components/settings/providers/model-table/model-capability-badges", () => ({
  ModelCapabilityBadges: () => <span>caps</span>,
}));

import { ModelTableRow } from "@/components/settings/providers/model-table/model-table-row";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AiModelRow } from "@/types/provider/ai-model-row";

const model = {
  id: "m1",
  label: "GPT",
  modelId: "gpt",
  modelType: "chat",
  isEnabled: true,
  providerId: "p1",
} as AiModelRow;

function renderRow(props: Partial<Parameters<typeof ModelTableRow>[0]> = {}) {
  const base = {
    model,
    providerName: "OpenAI",
    isSelected: false,
    isBusy: false,
    onToggleSelect: vi.fn(),
    onToggleEnabled: vi.fn(),
    onDelete: vi.fn(),
    ...props,
  };
  const ui = (p: typeof base) => (
    <TooltipProvider>
      <table>
        <tbody>
          <ModelTableRow {...p} />
        </tbody>
      </table>
    </TooltipProvider>
  );
  const utils = render(ui(base));
  return { ...utils, base, rerenderWith: (p: typeof base) => utils.rerender(ui(p)) };
}

describe("ModelTableRow", () => {
  it("does not re-render when props are referentially unchanged", () => {
    contextCellRender.mockClear();
    const { base, rerenderWith } = renderRow();
    expect(contextCellRender).toHaveBeenCalledTimes(1);
    rerenderWith({ ...base });
    expect(contextCellRender).toHaveBeenCalledTimes(1);
    rerenderWith({ ...base, isSelected: true });
    expect(contextCellRender).toHaveBeenCalledTimes(2);
  });

  it("wires select, enable-toggle and delete actions", async () => {
    const user = userEvent.setup();
    const { base } = renderRow();
    await user.click(screen.getByRole("checkbox", { name: "Select GPT" }));
    expect(base.onToggleSelect).toHaveBeenCalledWith("m1");
    await user.click(screen.getByRole("button", { name: "Disable model" }));
    expect(base.onToggleEnabled).toHaveBeenCalledWith(model, false);
    await user.click(screen.getByRole("button", { name: "Delete model" }));
    expect(base.onDelete).toHaveBeenCalledWith(model);
    expect(screen.getByRole("link", { name: "Edit Model" })).toHaveAttribute(
      "href",
      expect.stringContaining("m1"),
    );
  });

  it("renders embedding/both icons and disabled state", () => {
    renderRow({ model: { ...model, modelType: "embedding", isEnabled: false } });
    expect(screen.getByRole("button", { name: "Enable model" })).toBeInTheDocument();
    expect(screen.getByText("embedding")).toBeInTheDocument();
  });

  it("renders the both type", () => {
    renderRow({ model: { ...model, modelType: "both" } });
    expect(screen.getByText("both")).toBeInTheDocument();
  });
});
