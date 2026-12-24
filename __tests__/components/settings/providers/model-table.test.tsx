import {
  act,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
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
    promise: vi.fn((promise: Promise<unknown>) => promise),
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

  it("sorts by provider and label and filters visible selections", async () => {
    const user = userEvent.setup();
    const models = [
      {
        ...dummyModels[0],
        id: "hidden",
        label: "Orphan",
        providerId: "missing",
      },
      { ...dummyModels[0], id: "z", label: "Zeta" },
      { ...dummyModels[0], id: "b", label: "Beta", providerId: "p2" },
      { ...dummyModels[0], id: "a", label: "Alpha" },
    ];
    const providers = [
      ...dummyProviders,
      { ...dummyProviders[0], id: "p2", name: "Beta Provider" },
    ];
    const onRefresh = vi.fn();
    const { rerender } = render(
      <ModelTable
        models={models}
        providers={providers}
        onRefresh={onRefresh}
      />,
    );
    expect(
      screen
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getAllByRole("cell")[1].textContent),
    ).toEqual([
      expect.stringContaining("Orphan"),
      expect.stringContaining("Beta"),
      expect.stringContaining("Alpha"),
      expect.stringContaining("Zeta"),
    ]);
    expect(screen.getByText("Unknown")).toBeInTheDocument();
    rerender(
      <ModelTable
        models={[...models].reverse()}
        providers={providers}
        onRefresh={onRefresh}
      />,
    );
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("Orphan");
    await user.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    expect(screen.queryByText("1 selected")).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Select all" }));
    expect(screen.getByText("4 selected")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Select all" }));
    expect(screen.queryByText("4 selected")).not.toBeInTheDocument();
    const search = screen.getByRole("textbox");
    await user.type(search, "no matching model");
    expect(screen.getByText("No models found.")).toBeInTheDocument();
  });

  it("refreshes after an inline status update and reports rejected updates", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    vi.mocked(updateModels)
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", message: "Update refused" },
      })
      .mockResolvedValueOnce({ ok: true, value: { updatedCount: 1 } });
    render(
      <ModelTable
        models={dummyModels}
        providers={dummyProviders}
        onRefresh={onRefresh}
      />,
    );
    const button = screen.getByLabelText("Disable model");
    await user.click(button);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Update refused"),
    );
    expect(onRefresh).not.toHaveBeenCalled();
    await user.click(button);
    await waitFor(() => expect(onRefresh).toHaveBeenCalledOnce());
    expect(updateModels).toHaveBeenLastCalledWith("m1", { isEnabled: false });
  });

  it("allows cancelling a deletion and retries after a failed deletion", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    vi.mocked(deleteModel)
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", message: "Delete refused" },
      })
      .mockResolvedValueOnce({ ok: true, value: { deletedCount: 1 } });
    render(
      <ModelTable
        models={dummyModels}
        providers={dummyProviders}
        onRefresh={onRefresh}
      />,
    );
    const open = () =>
      user.click(screen.getByRole("button", { name: "Delete model" }));
    await open();
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(deleteModel).not.toHaveBeenCalled();
    await open();
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Delete",
      }),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Delete refused"),
    );
    expect(onRefresh).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    await open();
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Delete",
      }),
    );
    await waitFor(() => expect(onRefresh).toHaveBeenCalledOnce());
    expect(deleteModel).toHaveBeenLastCalledWith("m1");
    expect(toast.success).toHaveBeenCalledWith("Model deleted");
  });

  it("can cancel a bulk deletion or confirm it for the visible selection", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    vi.mocked(deleteModel).mockResolvedValueOnce({
      ok: true,
      value: { deletedCount: 1 },
    });
    render(
      <ModelTable
        models={dummyModels}
        providers={dummyProviders}
        onRefresh={onRefresh}
      />,
    );
    await user.click(screen.getByRole("checkbox", { name: "Select all" }));
    const bulkDelete = screen.getByRole("button", { name: /^delete$/i });
    await user.click(bulkDelete);
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(deleteModel).not.toHaveBeenCalled();
    await user.click(bulkDelete);
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Delete",
      }),
    );
    await waitFor(() => expect(onRefresh).toHaveBeenCalledOnce());
    expect(deleteModel).toHaveBeenCalledWith(["m1"]);
    expect(screen.queryByText("1 selected")).not.toBeInTheDocument();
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
});
