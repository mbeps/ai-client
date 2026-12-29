import { act, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithNuqs as render } from "@/__tests__/test-utils/nuqs-wrapper";
import { deleteModel } from "@/actions/models/delete-model";
import { updateModels } from "@/actions/models/update-model";
import { ModelTable } from "@/components/settings/providers/model-table";
import { ModelTableFilterToolbar } from "@/components/settings/providers/model-table/model-table-filter-toolbar";
import { ModelTableRow } from "@/components/settings/providers/model-table/model-table-row";
import { useModelTableActions } from "@/components/settings/providers/model-table/use-model-table-actions";
import { Table, TableBody } from "@/components/ui/table";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import type { AiModelRow } from "@/types/provider/ai-model-row";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";

vi.mock("@/lib/providers/invalidate-provider-registry-cache", () => ({
  invalidateProviderRegistryCache: vi.fn(),
}));

vi.mock("@/actions/models/delete-model", () => ({
  deleteModel: vi.fn(),
}));

vi.mock("@/actions/models/update-model", () => ({
  updateModels: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
  },
}));

describe("ModelTableFilterToolbar", () => {
  const dummyProviders: AiProviderRow[] = [
    {
      id: "p1",
      userId: "u1",
      name: "OpenRouter",
      baseUrl: "https://openrouter.ai/api/v1",
      requiresKey: true,
      isEnabled: true,
      customHeaders: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  it("renders search input with placeholder and dropdown triggers", () => {
    render(
      <ModelTableFilterToolbar
        search=""
        onSearchChange={vi.fn()}
        statusFilter="all"
        onStatusFilterChange={vi.fn()}
        providerFilter="all"
        onProviderFilterChange={vi.fn()}
        typeFilter="all"
        onTypeFilterChange={vi.fn()}
        providers={dummyProviders}
      />,
    );

    expect(screen.getByPlaceholderText("Search models...")).toBeInTheDocument();
    expect(screen.getByText("Everything")).toBeInTheDocument();
    expect(screen.getByText("All providers")).toBeInTheDocument();
    expect(screen.getByText("All types")).toBeInTheDocument();
  });

  it("displays capitalized types dropdown options when opened", async () => {
    const user = userEvent.setup();
    render(
      <ModelTableFilterToolbar
        search=""
        onSearchChange={vi.fn()}
        statusFilter="all"
        onStatusFilterChange={vi.fn()}
        providerFilter="all"
        onProviderFilterChange={vi.fn()}
        typeFilter="all"
        onTypeFilterChange={vi.fn()}
        providers={dummyProviders}
      />,
    );

    const typeTrigger = screen.getByRole("combobox", { name: /type filter/i });
    await user.click(typeTrigger);

    expect(screen.getByRole("option", { name: /chat/i })).toHaveTextContent("Chat");
    expect(screen.getByRole("option", { name: /embedding/i })).toHaveTextContent("Embedding");
    expect(screen.getByRole("option", { name: /both/i })).toHaveTextContent("Both");
  });
});

describe("ModelTableRow", () => {
  const dummyModel: AiModelRow = {
    id: "m1",
    userId: "u1",
    providerId: "p1",
    modelId: "anthropic/claude-3-7-sonnet-20250219-thinking-preview:extended",
    label: "Claude 3.7 Sonnet Extended Thinking",
    modelType: "chat",
    contextWindow: 200000,
    embeddingDimensions: null,
    capTools: true,
    capVision: true,
    capReasoning: true,
    capStructuredOutput: true,
    isEnabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it("renders model cell with width limits, truncate, and titles", () => {
    render(
      <Table>
        <TableBody>
          <ModelTableRow
            model={dummyModel}
            providerName="OpenRouter"
            isSelected={false}
            isBusy={false}
            onToggleSelect={vi.fn()}
            onToggleEnabled={vi.fn()}
            onEdit={vi.fn()}
            onDelete={vi.fn()}
          />
        </TableBody>
      </Table>,
    );

    const labelElement = screen.getByText("Claude 3.7 Sonnet Extended Thinking");
    expect(labelElement).toHaveAttribute("title", "Claude 3.7 Sonnet Extended Thinking");
    expect(labelElement).toHaveClass("truncate");

    const idElement = screen.getByText("anthropic/claude-3-7-sonnet-20250219-thinking-preview:extended");
    expect(idElement).toHaveAttribute("title", "anthropic/claude-3-7-sonnet-20250219-thinking-preview:extended");
    expect(idElement).toHaveClass("truncate");
    expect(idElement).toHaveClass("font-mono");

    const modelCell = labelElement.closest("td");
    expect(modelCell).toHaveClass("max-w-[260px]");
    expect(modelCell).toHaveClass("md:max-w-[320px]");

    const providerCell = screen.getByText("OpenRouter").closest("td");
    expect(providerCell).toHaveClass("hidden", "2xl:table-cell");

    const typeBadge = screen.getByText("chat");
    expect(typeBadge).toHaveClass("capitalize");
    expect(typeBadge.querySelector("svg")).toBeInTheDocument();

    // Check capability badges (icon-only with screen-reader labels and tooltips)
    expect(screen.getByText("Tool Calling")).toBeInTheDocument();
    expect(screen.getByText("Vision")).toBeInTheDocument();
    expect(screen.getByText("Reasoning")).toBeInTheDocument();
    expect(screen.getByText("Structured Output")).toBeInTheDocument();
    expect(screen.getByLabelText("Tool Calling")).toBeInTheDocument();
    expect(screen.getByLabelText("Vision")).toBeInTheDocument();
    expect(screen.getByLabelText("Reasoning")).toBeInTheDocument();
    expect(screen.getByLabelText("Structured Output")).toBeInTheDocument();
  });
});

describe("ModelTable", () => {
  const dummyProviders: AiProviderRow[] = [
    {
      id: "p1",
      userId: "u1",
      name: "OpenRouter",
      baseUrl: "https://openrouter.ai/api/v1",
      requiresKey: true,
      isEnabled: true,
      customHeaders: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const dummyModels: AiModelRow[] = [
    {
      id: "m1",
      userId: "u1",
      providerId: "p1",
      modelId: "anthropic/claude-3-7-sonnet",
      label: "Claude 3.7 Sonnet",
      modelType: "chat",
      contextWindow: 200000,
      embeddingDimensions: null,
      capTools: true,
      capVision: true,
      capReasoning: true,
      capStructuredOutput: true,
      isEnabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  it("applies overflow containment classes and wraps bulk actions when selecting all models", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ModelTable
        models={dummyModels}
        providers={dummyProviders}
        onRefresh={vi.fn(async () => {})}
      />,
    );

    const root = container.firstElementChild;
    expect(root).toHaveClass("min-w-0");

    const tableContainer = container.querySelector(
      "[data-slot='table-container']",
    );
    expect(tableContainer).toHaveClass("w-full", "overflow-x-auto");
    expect(tableContainer?.parentElement).toHaveClass(
      "w-full",
      "overflow-hidden",
      "rounded-md",
      "border",
    );

    const table = tableContainer?.querySelector("table");
    expect(table).toHaveClass("w-full", "table-fixed");

    const actionsHeader = screen.getByRole("columnheader", { name: "Actions" });
    expect(actionsHeader).toHaveClass("w-[104px]");

    const selectAll = screen.getByRole("checkbox", { name: "Select all" });
    await user.click(selectAll);

    expect(screen.getByText("1 selected")).toBeInTheDocument();
    const bulkEnableBtn = screen.getByRole("button", { name: /enable/i });
    expect(bulkEnableBtn).toBeInTheDocument();

    const addModelLink = screen.getByRole("link", { name: /add model/i });
    expect(addModelLink.parentElement).toHaveClass("shrink-0");
  });

  it("renders disabled Add Model button (not a link) when providers is empty", () => {
    render(
      <ModelTable
        models={[]}
        providers={[]}
        onRefresh={vi.fn(async () => {})}
      />,
    );

    const addModelBtn = screen.getByRole("button", { name: /add model/i });
    expect(addModelBtn).toBeDisabled();
    expect(screen.queryByRole("link", { name: /add model/i })).toBeNull();
  });

  it("chunks >1000 selected IDs into 1000-item batches for bulk delete and enable/disable", async () => {
    vi.mocked(deleteModel).mockResolvedValue({
      ok: true,
      value: { deletedCount: 1000 },
    });
    vi.mocked(updateModels).mockResolvedValue({
      ok: true,
      value: [],
    });

    const ids = new Set(
      Array.from(
        { length: 1005 },
        (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
      ),
    );
    const onRefresh = vi.fn(async () => {});
    const setSelectedIds = vi.fn();
    const setIsBulkDeleteConfirmOpen = vi.fn();

    const { result } = renderHook(() =>
      useModelTableActions(
        onRefresh,
        ids,
        setSelectedIds,
        setIsBulkDeleteConfirmOpen,
      ),
    );

    await act(async () => {
      await result.current.handleBulkAction("enable");
    });

    expect(updateModels).toHaveBeenCalledTimes(2);
    expect(vi.mocked(updateModels).mock.calls[0]?.[0]).toHaveLength(1000);
    expect(vi.mocked(updateModels).mock.calls[1]?.[0]).toHaveLength(5);
    expect(invalidateProviderRegistryCache).toHaveBeenCalledWith(undefined, {
      silent: true,
    });

    vi.mocked(invalidateProviderRegistryCache).mockClear();
    await act(async () => {
      await result.current.executeBulkDelete();
    });

    expect(deleteModel).toHaveBeenCalledTimes(2);
    expect(vi.mocked(deleteModel).mock.calls[0]?.[0]).toHaveLength(1000);
    expect(vi.mocked(deleteModel).mock.calls[1]?.[0]).toHaveLength(5);
    expect(invalidateProviderRegistryCache).toHaveBeenCalledWith(undefined, {
      silent: true,
    });
  });

  it("stays busy until the second chunk settles and keeps only failed selections", async () => {
    const ids = new Set(Array.from({ length: 1001 }, (_, index) => `model-${index}`));
    const refresh = vi.fn(async () => {});
    const select = vi.fn();
    let settle!: (result: { ok: false; error: { code: "FORBIDDEN"; message: string } }) => void;
    vi.mocked(updateModels).mockReset()
      .mockResolvedValueOnce({ ok: true, value: [] })
      .mockImplementationOnce(() => new Promise((resolve) => { settle = resolve; }));
    const { result } = renderHook(() => useModelTableActions(refresh, ids, select, vi.fn()));
    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.handleBulkAction("enable");
      await Promise.resolve();
    });
    expect(result.current.busyModelId).toBe("bulk");
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => {
      settle({ ok: false, error: { code: "FORBIDDEN", message: "Not allowed" } });
      await pending;
    });
    expect(result.current.busyModelId).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(select.mock.calls[0][0](ids)).toEqual(new Set(["model-1000"]));
  });

});
