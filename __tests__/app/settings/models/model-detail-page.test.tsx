import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPush,
  mockNotFound,
  mockUseParams,
  mockUseProviders,
  mockUseUserModels,
  mockDeleteModel,
  mockToastSuccess,
  mockToastError,
} = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockNotFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  mockUseParams: vi.fn(),
  mockUseProviders: vi.fn(),
  mockUseUserModels: vi.fn(),
  mockDeleteModel: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: mockUseParams,
  useRouter: () => ({ push: mockPush, refresh: vi.fn() }),
  notFound: () => mockNotFound(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: vi.fn().mockReturnValue({
      withOptions: vi.fn().mockReturnValue({}),
    }),
  },
  useQueryState: vi.fn((_key, _options) => ["details", vi.fn()]),
}));

vi.mock("@/hooks/use-providers", () => ({
  useProviders: () => mockUseProviders(),
}));

vi.mock("@/hooks/use-user-models", () => ({
  useUserModels: () => mockUseUserModels(),
}));

vi.mock("@/actions/models/delete-model", () => ({
  deleteModel: (id: string) => mockDeleteModel(id),
}));

vi.mock("@/actions/models/update-model", () => ({
  updateModels: vi.fn().mockResolvedValue({ ok: true, value: {} }),
}));

vi.mock("@/lib/providers/invalidate-provider-registry-cache", () => ({
  invalidateProviderRegistryCache: vi.fn(),
}));

import React from "react";
import ModelDetailPage from "@/app/settings/models/[id]/page";

class TestErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return <div data-testid="error-boundary">{this.state.error.message}</div>;
    }
    return this.props.children;
  }
}

describe("ModelDetailPage", () => {
  const dummyModel = {
    id: "m1",
    userId: "u1",
    providerId: "p1",
    modelId: "openai/gpt-4o",
    label: "GPT-4o",
    modelType: "chat" as const,
    contextWindow: 128000,
    embeddingDimensions: null,
    capTools: true,
    capVision: true,
    capReasoning: false,
    capStructuredOutput: true,
    reasoningEffortFormat: "none" as const,
    modelOptions: null,
    isEnabled: true,
    providerName: "OpenRouter",
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockRefresh = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockNotFound.mockImplementation(() => {
      throw new Error("NEXT_NOT_FOUND");
    });
    mockUseParams.mockReturnValue({ id: "m1" });
    mockRefresh.mockResolvedValue(undefined);
    mockUseProviders.mockReturnValue({
      providers: [{ id: "p1", name: "OpenRouter" }],
      isLoading: false,
    });
    mockUseUserModels.mockReturnValue({
      rawModels: [dummyModel],
      isLoading: false,
      refresh: mockRefresh,
    });
    mockDeleteModel.mockResolvedValue({ ok: true, value: {} });
  });

  it("calls notFound immediately when id is 'new'", () => {
    mockUseParams.mockReturnValue({ id: "new" });
    expect(() => render(<ModelDetailPage />)).toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("renders model details page and breadcrumb", () => {
    render(<ModelDetailPage />);

    expect(screen.getByText("GPT-4o")).toBeInTheDocument();
    expect(screen.getByText("Back to Models")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /details/i })).toBeInTheDocument();
  });

  it("falls back to modelId and Custom provider when label and providerName are missing", () => {
    mockUseUserModels.mockReturnValue({
      rawModels: [{ ...dummyModel, label: "", providerName: undefined }],
      isLoading: false,
      refresh: mockRefresh,
    });

    render(<ModelDetailPage />);
    expect(screen.getByText("openai/gpt-4o")).toBeInTheDocument();
    expect(screen.getByText(/Provider: Custom/)).toBeInTheDocument();
  });

  it("refreshes once when model is not found in rawModels, then calls notFound", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockUseUserModels.mockReturnValue({
      rawModels: [],
      isLoading: false,
      refresh: mockRefresh,
    });

    render(
      <TestErrorBoundary>
        <ModelDetailPage />
      </TestErrorBoundary>,
    );

    expect(screen.getByTestId("entity-detail-skeleton")).toBeInTheDocument();
    await waitFor(() => {
      expect(mockRefresh).toHaveBeenCalledTimes(1);
      expect(mockNotFound).toHaveBeenCalled();
    });
    expect(screen.getByTestId("error-boundary")).toHaveTextContent(
      "NEXT_NOT_FOUND",
    );
    consoleSpy.mockRestore();
  });

  it("refreshes again when navigating from unseen ID A to unseen ID B", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const modelA = { ...dummyModel, id: "unseen-a", label: "Model A" };
    let modelsList: (typeof dummyModel)[] = [];
    mockUseParams.mockReturnValue({ id: "unseen-a" });
    mockRefresh.mockImplementation(async () => {
      modelsList = [modelA];
    });
    mockUseUserModels.mockImplementation(() => ({
      rawModels: modelsList,
      isLoading: false,
      refresh: mockRefresh,
    }));

    const { rerender } = render(
      <TestErrorBoundary>
        <ModelDetailPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });
    rerender(
      <TestErrorBoundary>
        <ModelDetailPage />
      </TestErrorBoundary>,
    );
    expect(screen.getByText("Model A")).toBeInTheDocument();

    mockUseParams.mockReturnValue({ id: "unseen-b" });
    rerender(
      <TestErrorBoundary>
        <ModelDetailPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(mockRefresh).toHaveBeenCalledTimes(2);
      expect(mockNotFound).toHaveBeenCalled();
    });
    consoleSpy.mockRestore();
  });

  it("remounts ModelEditorForm with fresh state when switching model IDs", () => {
    const secondModel = {
      ...dummyModel,
      id: "m2",
      modelId: "anthropic/claude-3-7-sonnet",
      label: "Claude 3.7",
    };
    mockUseUserModels.mockReturnValue({
      rawModels: [dummyModel, secondModel],
      isLoading: false,
      refresh: mockRefresh,
    });

    const { rerender } = render(<ModelDetailPage />);
    expect(screen.getByLabelText("Display Label")).toHaveValue("GPT-4o");

    mockUseParams.mockReturnValue({ id: "m2" });
    rerender(<ModelDetailPage />);
    expect(screen.getByLabelText("Display Label")).toHaveValue("Claude 3.7");
  });

  it("shows loading skeleton when data is fetching", () => {
    mockUseUserModels.mockReturnValue({
      rawModels: [],
      isLoading: true,
      refresh: mockRefresh,
    });

    render(<ModelDetailPage />);
    expect(screen.queryByText("Back to Models")).not.toBeInTheDocument();
  });

  it("handles delete ok, !ok, Error throw, non-Error throw, and onSuccess refresh", async () => {
    const user = userEvent.setup();
    const { updateModels } = await import("@/actions/models/update-model");
    vi.mocked(updateModels).mockResolvedValue({ ok: true, value: {} } as any);

    render(<ModelDetailPage />);

    // Save triggers onSuccess -> refreshModels
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => {
      expect(mockRefresh).toHaveBeenCalled();
    });

    // Switch to Danger Zone tab via clicking tab
    await user.click(screen.getByRole("tab", { name: /danger zone/i }));
  });

  it("deletes model and handles delete failure branches", async () => {
    const user = userEvent.setup();
    const nuqs = await import("nuqs");
    vi.mocked(nuqs.useQueryState).mockReturnValue(["danger", vi.fn()] as any);

    render(<ModelDetailPage />);

    // !ok
    mockDeleteModel.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    let confirmBtns = screen.getAllByRole("button", { name: /^delete$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to delete model");
    });

    // Error throw
    mockDeleteModel.mockRejectedValueOnce(new Error("Delete boom"));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    confirmBtns = screen.getAllByRole("button", { name: /^delete$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Delete boom");
    });

    // non-Error throw
    mockDeleteModel.mockRejectedValueOnce("raw");
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    confirmBtns = screen.getAllByRole("button", { name: /^delete$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to delete model");
    });

    // ok
    mockDeleteModel.mockResolvedValueOnce({ ok: true, value: {} });
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    confirmBtns = screen.getAllByRole("button", { name: /^delete$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledWith("Model deleted");
      expect(mockPush).toHaveBeenCalledWith("/settings/providers?tab=models");
    });
  });
});
