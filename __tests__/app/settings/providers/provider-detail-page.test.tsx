import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const {
  mockPush,
  mockNotFound,
  mockUseParams,
  mockUseProviders,
  mockUpdateProvider,
  mockDeleteProvider,
  mockInvalidate,
  mockToastSuccess,
  mockToastError,
  mockSetTab,
} = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockNotFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  mockUseParams: vi.fn(),
  mockUseProviders: vi.fn(),
  mockUpdateProvider: vi.fn(),
  mockDeleteProvider: vi.fn(),
  mockInvalidate: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
  mockSetTab: vi.fn(),
}));

let currentQueryTab = "general";

vi.mock("next/navigation", () => ({
  useParams: mockUseParams,
  useRouter: () => ({ push: mockPush, refresh: vi.fn() }),
  notFound: () => mockNotFound(),
}));

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: vi.fn().mockReturnValue({
      withOptions: vi.fn().mockReturnValue({}),
    }),
  },
  useQueryState: vi.fn(() => [currentQueryTab, mockSetTab]),
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

vi.mock("@/hooks/use-providers", () => ({
  useProviders: () => mockUseProviders(),
}));

vi.mock("@/actions/providers/update-provider", () => ({
  updateProvider: (...args: unknown[]) => mockUpdateProvider(...args),
}));

vi.mock("@/actions/providers/delete-provider", () => ({
  deleteProvider: (...args: unknown[]) => mockDeleteProvider(...args),
}));

vi.mock("@/lib/providers/invalidate-provider-registry-cache", () => ({
  invalidateProviderRegistryCache: () => mockInvalidate(),
}));

import React from "react";
import ProviderDetailPage from "@/app/settings/providers/[id]/page";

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

const makeProvider = (overrides: Partial<AiProviderRow> = {}): AiProviderRow => ({
  id: "prov-1",
  userId: "user-1",
  name: "OpenRouter",
  baseUrl: "https://openrouter.ai/api/v1",
  apiKey: "enc",
  headers: null,
  requiresKey: true,
  isEnabled: true,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
  ...overrides,
});

describe("ProviderDetailPage", () => {
  const mockRefresh = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    currentQueryTab = "general";
    mockNotFound.mockImplementation(() => {
      throw new Error("NEXT_NOT_FOUND");
    });
    mockUseParams.mockReturnValue({ id: "prov-1" });
    mockRefresh.mockResolvedValue(undefined);
    mockUseProviders.mockReturnValue({
      providers: [makeProvider()],
      isLoading: false,
      refresh: mockRefresh,
    });
  });

  it("calls notFound immediately when id is 'new'", () => {
    mockUseParams.mockReturnValue({ id: "new" });
    expect(() => render(<ProviderDetailPage />)).toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("shows skeleton while initial providers are loading", () => {
    mockUseProviders.mockReturnValue({
      providers: [],
      isLoading: true,
      refresh: mockRefresh,
    });

    render(<ProviderDetailPage />);
    expect(screen.getByTestId("entity-detail-skeleton")).toBeInTheDocument();
  });

  it("refreshes once for unseen ID in populated cache, then calls notFound when still absent", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockUseParams.mockReturnValue({ id: "unseen-id" });
    mockUseProviders.mockReturnValue({
      providers: [makeProvider({ id: "other-id" })],
      isLoading: false,
      refresh: mockRefresh,
    });

    render(
      <TestErrorBoundary>
        <ProviderDetailPage />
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
    const provA = makeProvider({ id: "unseen-a", name: "Provider A" });
    mockUseParams.mockReturnValue({ id: "unseen-a" });
    let providersList: AiProviderRow[] = [];
    mockRefresh.mockImplementation(async () => {
      providersList = [provA];
    });
    mockUseProviders.mockImplementation(() => ({
      providers: providersList,
      isLoading: false,
      refresh: mockRefresh,
    }));

    const { rerender } = render(
      <TestErrorBoundary>
        <ProviderDetailPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });
    rerender(
      <TestErrorBoundary>
        <ProviderDetailPage />
      </TestErrorBoundary>,
    );
    expect(screen.getByText("Provider A")).toBeInTheDocument();

    mockUseParams.mockReturnValue({ id: "unseen-b" });
    rerender(
      <TestErrorBoundary>
        <ProviderDetailPage />
      </TestErrorBoundary>,
    );

    await waitFor(() => {
      expect(mockRefresh).toHaveBeenCalledTimes(2);
      expect(mockNotFound).toHaveBeenCalled();
    });
    consoleSpy.mockRestore();
  });

  it("does not clobber unsaved edits when providers array re-renders with same id and updatedAt", async () => {
    const prov = makeProvider();
    mockUseProviders.mockReturnValue({
      providers: [prov],
      isLoading: false,
      refresh: mockRefresh,
    });

    const { rerender } = render(<ProviderDetailPage />);
    const nameInput = screen.getByLabelText("Name");
    fireEvent.change(nameInput, { target: { value: "Unsaved Name" } });
    expect(nameInput).toHaveValue("Unsaved Name");

    mockUseProviders.mockReturnValue({
      providers: [{ ...prov }],
      isLoading: false,
      refresh: mockRefresh,
    });
    rerender(<ProviderDetailPage />);

    expect(screen.getByLabelText("Name")).toHaveValue("Unsaved Name");
  });

  it("resets clearHeaders and syncs form when switching provider IDs", async () => {
    const user = userEvent.setup();
    const prov1 = makeProvider({ id: "prov-1", headers: '{"x":"y"}' });
    const prov2 = makeProvider({
      id: "prov-2",
      name: "Anthropic",
      baseUrl: "https://api.anthropic.com/v1",
      headers: '{"a":"b"}',
    });

    mockUseProviders.mockReturnValue({
      providers: [prov1, prov2],
      isLoading: false,
      refresh: mockRefresh,
    });

    const { rerender } = render(<ProviderDetailPage />);
    await user.click(
      screen.getByRole("button", { name: /clear saved headers/i }),
    );
    expect(
      screen.getByRole("button", { name: /keep saved headers/i }),
    ).toBeInTheDocument();

    mockUseParams.mockReturnValue({ id: "prov-2" });
    rerender(<ProviderDetailPage />);

    expect(screen.getByLabelText("Name")).toHaveValue("Anthropic");
    expect(
      screen.getByRole("button", { name: /clear saved headers/i }),
    ).toBeInTheDocument();
  });

  it("saves provider updates with filtered headers and handles errors", async () => {
    const user = userEvent.setup();
    mockUpdateProvider.mockResolvedValueOnce({ ok: true, value: makeProvider() });

    render(<ProviderDetailPage />);

    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(mockUpdateProvider).toHaveBeenCalledWith(
        "prov-1",
        expect.objectContaining({
          name: "OpenRouter",
          baseUrl: "https://openrouter.ai/api/v1",
          headers: {},
        }),
      );
      expect(mockInvalidate).toHaveBeenCalled();
      expect(mockRefresh).toHaveBeenCalled();
      expect(mockToastSuccess).toHaveBeenCalledWith("Provider updated");
    });

    // !res.ok
    mockUpdateProvider.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to save provider");
    });

    // thrown Error and non-Error
    mockUpdateProvider.mockRejectedValueOnce(new Error("Save boom"));
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Save boom");
    });

    mockUpdateProvider.mockRejectedValueOnce("raw");
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to save provider");
    });
  });

  it("handles provider save with apiKey, header rows, clearHeaders, and switch toggle", async () => {
    const user = userEvent.setup();
    mockUpdateProvider.mockResolvedValue({ ok: true, value: makeProvider() });
    mockUseProviders.mockReturnValue({
      providers: [makeProvider({ headers: '{"x":"y"}' })],
      isLoading: false,
      refresh: mockRefresh,
    });

    render(<ProviderDetailPage />);

    await user.click(screen.getAllByRole("switch")[0]);
    fireEvent.change(screen.getByLabelText(/^api key$/i), {
      target: { value: "sk-new" },
    });
    await user.click(
      screen.getByRole("button", { name: /clear saved headers/i }),
    );
    fireEvent.change(screen.getByPlaceholderText(/header name/i), {
      target: { value: "X-Custom" },
    });
    fireEvent.change(screen.getByPlaceholderText(/enter new value to replace/i), {
      target: { value: "val" },
    });

    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(mockUpdateProvider).toHaveBeenCalledWith(
        "prov-1",
        expect.objectContaining({
          apiKey: "sk-new",
          headers: { "X-Custom": "val" },
          clearHeaders: true,
          isEnabled: false,
        }),
      );
    });
  });

  it("handles delete success, !ok, Error throw, and non-Error throw", async () => {
    const user = userEvent.setup();
    currentQueryTab = "danger";

    render(<ProviderDetailPage />);

    // !ok
    mockDeleteProvider.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    let confirmBtns = screen.getAllByRole("button", { name: /^delete$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to delete provider");
    });

    // Error throw
    mockDeleteProvider.mockRejectedValueOnce(new Error("Delete boom"));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    confirmBtns = screen.getAllByRole("button", { name: /^delete$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Delete boom");
    });

    // non-Error throw
    mockDeleteProvider.mockRejectedValueOnce("raw");
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    confirmBtns = screen.getAllByRole("button", { name: /^delete$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Failed to delete provider");
    });

    // ok
    mockDeleteProvider.mockResolvedValueOnce({ ok: true, value: undefined });
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    confirmBtns = screen.getAllByRole("button", { name: /^delete$/i });
    await user.click(confirmBtns[confirmBtns.length - 1]);
    await waitFor(() => {
      expect(mockInvalidate).toHaveBeenCalled();
      expect(mockToastSuccess).toHaveBeenCalledWith("Provider deleted");
      expect(mockPush).toHaveBeenCalledWith("/settings/providers");
    });
  });
});
