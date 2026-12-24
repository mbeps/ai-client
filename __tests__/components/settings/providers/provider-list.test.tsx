import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithNuqs as render } from "@/__tests__/test-utils/nuqs-wrapper";
import { syncProviderModels } from "@/actions/models/sync-provider-models";
import { deleteProvider } from "@/actions/providers/delete-provider";
import { testProviderConnection } from "@/actions/providers/test-provider-connection";
import { toggleProvider } from "@/actions/providers/toggle-provider";
import { ProviderList } from "@/components/settings/providers/provider-list";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";

const mockHandleApiError = vi.fn();
vi.mock("@/hooks/use-api-error", () => ({
  useApiError: () => ({ handleApiError: mockHandleApiError }),
}));

vi.mock("@/actions/models/sync-provider-models", () => ({
  syncProviderModels: vi.fn(),
}));
vi.mock("@/actions/providers/delete-provider", () => ({
  deleteProvider: vi.fn(),
}));
vi.mock("@/actions/providers/test-provider-connection", () => ({
  testProviderConnection: vi.fn(),
}));
vi.mock("@/actions/providers/toggle-provider", () => ({
  toggleProvider: vi.fn(),
}));
vi.mock("@/lib/providers/invalidate-provider-registry-cache", () => ({
  invalidateProviderRegistryCache: vi.fn(),
}));

const mockToastSuccess = vi.fn();
const mockToastWarning = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    warning: (...args: unknown[]) => mockToastWarning(...args),
  },
}));

vi.mock("@/components/settings/providers/provider-card", () => ({
  ProviderCard: ({
    provider,
    onTest,
    onSync,
    onToggle,
    onDelete,
  }: {
    provider: AiProviderRow;
    onTest: () => void;
    onSync: () => void;
    onToggle: (checked: boolean) => void;
    onDelete: () => void;
  }) => (
    <div data-testid={`provider-${provider.id}`}>
      <span>{provider.name}</span>
      <button type="button" onClick={onTest}>
        Test {provider.name}
      </button>
      <button type="button" onClick={onSync}>
        Sync {provider.name}
      </button>
      <button type="button" onClick={() => onToggle(!provider.isEnabled)}>
        Toggle {provider.name}
      </button>
      <button type="button" onClick={onDelete}>
        Delete {provider.name}
      </button>
    </div>
  ),
}));

const providerFixture: AiProviderRow = {
  id: "prov-1",
  userId: "user-1",
  name: "OpenAI",
  baseUrl: "https://api.openai.com/v1",
  apiKey: "[REDACTED]",
  requiresKey: true,
  isEnabled: true,
  headers: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("ProviderList", () => {
  const onRefresh = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("onTest runs without invalidating cache or calling onRefresh", async () => {
    const user = userEvent.setup();
    vi.mocked(testProviderConnection).mockResolvedValueOnce({
      ok: true,
      value: { ok: true },
    } as never);

    render(
      <ProviderList
        providers={[providerFixture]}
        onRefresh={onRefresh}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Test OpenAI" }));

    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledWith("Connection successful");
    });
    expect(invalidateProviderRegistryCache).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();

    // Failed test also skips invalidation and refresh
    vi.mocked(testProviderConnection).mockResolvedValueOnce({
      ok: false,
      error: { code: "UPSTREAM_HTTP", message: "Bad key" },
    } as never);
    await user.click(screen.getByRole("button", { name: "Test OpenAI" }));
    await waitFor(() => {
      expect(mockHandleApiError).toHaveBeenCalledWith(
        { code: "UPSTREAM_HTTP", message: "Bad key" },
        "Connection failed",
      );
    });
    expect(invalidateProviderRegistryCache).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();

    // Thrown test error also handled cleanly
    vi.mocked(testProviderConnection).mockRejectedValueOnce(new Error("Boom"));
    await user.click(screen.getByRole("button", { name: "Test OpenAI" }));
    await waitFor(() => {
      expect(mockHandleApiError).toHaveBeenCalledWith(
        expect.any(Error),
        "Connection failed",
      );
    });
  });

  it("failed onSync does not invalidate cache or call onRefresh; successful onSync invalidates silently and refreshes", async () => {
    const user = userEvent.setup();
    vi.mocked(syncProviderModels).mockResolvedValueOnce({
      ok: false,
      error: { code: "INTERNAL", message: "Sync err" },
    } as never);

    render(
      <ProviderList
        providers={[providerFixture]}
        onRefresh={onRefresh}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Sync OpenAI" }));

    await waitFor(() => {
      expect(mockHandleApiError).toHaveBeenCalledWith(
        { code: "INTERNAL", message: "Sync err" },
        "Model sync failed",
      );
    });
    expect(invalidateProviderRegistryCache).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();

    // Successful sync with limitExceeded
    vi.mocked(syncProviderModels).mockResolvedValueOnce({
      ok: true,
      value: {
        added: 1000,
        unchanged: 0,
        deleted: 0,
        limitExceeded: true,
        totalDiscovered: 1500,
      },
    } as never);
    await user.click(screen.getByRole("button", { name: "Sync OpenAI" }));
    await waitFor(() => {
      expect(invalidateProviderRegistryCache).toHaveBeenCalledWith(undefined, {
        silent: true,
      });
      expect(onRefresh).toHaveBeenCalledTimes(1);
    });
    expect(mockToastWarning).toHaveBeenCalled();
  });

  it("onToggle and onDelete call invalidateProviderRegistryCache(undefined, { silent: true }) before onRefresh", async () => {
    const user = userEvent.setup();
    vi.mocked(toggleProvider).mockResolvedValueOnce({ ok: true } as never);
    vi.mocked(deleteProvider).mockResolvedValueOnce({ ok: true } as never);

    render(
      <ProviderList
        providers={[providerFixture]}
        onRefresh={onRefresh}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Toggle OpenAI" }));
    await waitFor(() => {
      expect(invalidateProviderRegistryCache).toHaveBeenCalledWith(undefined, {
        silent: true,
      });
      expect(onRefresh).toHaveBeenCalledTimes(1);
    });

    vi.mocked(invalidateProviderRegistryCache).mockClear();
    onRefresh.mockClear();

    await user.click(screen.getByRole("button", { name: "Delete OpenAI" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => {
      expect(invalidateProviderRegistryCache).toHaveBeenCalledWith(undefined, {
        silent: true,
      });
      expect(onRefresh).toHaveBeenCalledTimes(1);
    });
  });
});
