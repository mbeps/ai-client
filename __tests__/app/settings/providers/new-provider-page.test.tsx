import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createProvider } from "@/actions/providers/create-provider";
import NewProviderPage from "@/app/settings/providers/new/page";
import { ROUTES } from "@/config/routes";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";

const { Push, SuccessToast, ErrorToast } = vi.hoisted(() => ({
  Push: vi.fn(),
  SuccessToast: vi.fn(),
  ErrorToast: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: Push }),
  unstable_rethrow: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: SuccessToast, error: ErrorToast },
}));
vi.mock("@/actions/providers/create-provider", () => ({
  createProvider: vi.fn(),
}));
vi.mock("@/lib/providers/invalidate-provider-registry-cache", () => ({
  invalidateProviderRegistryCache: vi.fn(),
}));

const CreatedProvider = {
  id: "new-provider",
  name: "Demo provider",
  baseUrl: "https://api.example.test/v1",
  apiKey: null,
  headers: null,
  isEnabled: true,
  requiresKey: true,
  createdAt: new Date("2026-11-20T10:00:00Z"),
  updatedAt: new Date("2026-11-20T10:00:00Z"),
  userId: "user-1",
};

function FillProvider() {
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: " Demo provider " },
  });
  fireEvent.change(screen.getByLabelText("Base URL"), {
    target: { value: " https://api.example.test/v1 " },
  });
}

describe("New provider page", () => {
  beforeEach(() => vi.resetAllMocks());

  it("requires both a name and URL before enabling creation", () => {
    render(<NewProviderPage />);
    const Submit = screen.getByRole("button", { name: "Add Provider" });
    expect(Submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Demo" },
    });
    expect(Submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Base URL"), {
      target: { value: "https://api.example.test" },
    });
    expect(Submit).toBeEnabled();
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      ROUTES.SETTINGS.PROVIDERS.path,
    );
  });

  it("saves normalized credentials and headers, invalidates the registry, and returns to the list", async () => {
    const User = userEvent.setup();
    vi.mocked(createProvider).mockResolvedValueOnce({
      ok: true,
      value: CreatedProvider,
    });
    render(<NewProviderPage />);
    FillProvider();
    fireEvent.change(screen.getByLabelText("API Key"), {
      target: { value: " test-key " },
    });
    fireEvent.change(screen.getByLabelText("Header name 1"), {
      target: { value: " X-Client " },
    });
    fireEvent.change(screen.getByLabelText("Header value 1"), {
      target: { value: " demo " },
    });
    await User.click(screen.getByRole("button", { name: "Add Header" }));
    fireEvent.change(screen.getByLabelText("Header name 2"), {
      target: { value: "X-Incomplete" },
    });
    await User.click(screen.getByRole("button", { name: "Add Provider" }));

    expect(createProvider).toHaveBeenCalledWith({
      name: "Demo provider",
      baseUrl: "https://api.example.test/v1",
      apiKey: "test-key",
      headers: { "X-Client": "demo" },
      requiresKey: true,
      isEnabled: true,
    });
    expect(invalidateProviderRegistryCache).toHaveBeenCalledOnce();
    expect(SuccessToast).toHaveBeenCalledWith("Provider created");
    expect(Push).toHaveBeenCalledWith(ROUTES.SETTINGS.PROVIDERS.path);
  });

  it("allows a disabled, keyless provider and prevents duplicate submissions while saving", async () => {
    const User = userEvent.setup();
    let Complete!: () => void;
    vi.mocked(createProvider).mockImplementationOnce(
      () =>
        new Promise((Resolve) => {
          Complete = () =>
            Resolve({
              ok: true,
              value: {
                ...CreatedProvider,
                id: "keyless",
                isEnabled: false,
                requiresKey: false,
              },
            });
        }),
    );
    render(<NewProviderPage />);
    FillProvider();
    await User.click(screen.getByRole("switch", { name: "Requires API key" }));
    await User.click(screen.getByRole("switch", { name: "Provider enabled" }));
    expect(screen.queryByLabelText("API Key")).not.toBeInTheDocument();
    const Submit = screen.getByRole("button", { name: "Add Provider" });
    await User.click(Submit);
    expect(Submit).toBeDisabled();
    await User.click(Submit);
    expect(createProvider).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        apiKey: undefined,
        headers: {},
        requiresKey: false,
        isEnabled: false,
      }),
    );
    Complete();
    await waitFor(() => expect(Submit).toBeEnabled());
  });

  it.each([
    [
      "server message",
      {
        ok: false,
        error: {
          code: "INTERNAL",
          ref: "test-error",
          message: "Duplicate provider",
        },
      },
      "Duplicate provider",
    ],
    [
      "empty server message",
      {
        ok: false,
        error: { code: "INTERNAL", ref: "test-error", message: "" },
      },
      "Failed to create provider",
    ],
  ] as const)(
    "keeps the form open after a rejected save (%s)",
    async (_, Result, Expected) => {
      vi.mocked(createProvider).mockResolvedValueOnce(Result);
      render(<NewProviderPage />);
      FillProvider();
      await userEvent.click(
        screen.getByRole("button", { name: "Add Provider" }),
      );
      expect(ErrorToast).toHaveBeenCalledWith(Expected);
      expect(Push).not.toHaveBeenCalled();
      expect(invalidateProviderRegistryCache).not.toHaveBeenCalled();
    },
  );

  it.each([
    [new Error("Network unavailable"), "Network unavailable"],
    [null, "Failed to create provider"],
  ])(
    "reports transport failures and allows retry (%s)",
    async (Failure, Expected) => {
      vi.mocked(createProvider).mockRejectedValueOnce(Failure);
      render(<NewProviderPage />);
      FillProvider();
      const Submit = screen.getByRole("button", { name: "Add Provider" });
      await userEvent.click(Submit);
      expect(ErrorToast).toHaveBeenCalledWith(Expected);
      expect(Submit).toBeEnabled();
      expect(Push).not.toHaveBeenCalled();
    },
  );
});
