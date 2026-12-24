import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { exportData } from "@/actions/data-transfer/export-data";
import { importData } from "@/actions/data-transfer/import-data";
import { ImportExportPanel } from "@/components/settings/providers/import-export-panel";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import { DATA_TRANSFER_FORMAT } from "@/schemas/data-transfer/data-transfer";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/actions/data-transfer/export-data", () => ({
  exportData: vi.fn(),
}));

vi.mock("@/actions/data-transfer/import-data", () => ({
  importData: vi.fn(),
}));

vi.mock("@/lib/providers/invalidate-provider-registry-cache", () => ({
  invalidateProviderRegistryCache: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("ImportExportPanel UI component", () => {
  const mockProviders: AiProviderRow[] = [
    {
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
    },
    {
      id: "prov-2",
      userId: "user-1",
      name: "Ollama Local",
      baseUrl: "http://localhost:11434/v1",
      apiKey: null,
      requiresKey: false,
      isEnabled: true,
      headers: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const onRefresh = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.URL.createObjectURL = vi.fn(() => "blob:mock-url");
    globalThis.URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  function makeUnifiedPayload() {
    return JSON.stringify({
      format: DATA_TRANSFER_FORMAT,
      version: "1",
      exportedAt: new Date().toISOString(),
      providers: [
        {
          name: "Ollama A",
          baseUrl: "http://localhost:11434/v1",
          requiresKey: false,
          models: [],
        },
      ],
    });
  }

  it("renders export and import buttons and per-provider export options", () => {
    render(
      <ImportExportPanel providers={mockProviders} onRefresh={onRefresh} />,
    );

    expect(screen.getByRole("button", { name: /Export All/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Import/i })).toBeInTheDocument();
    expect(screen.getByText("Per-provider export")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /OpenAI/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Ollama Local/i })).toBeInTheDocument();
  });

  it("does not render per-provider section when providers list is empty", () => {
    render(<ImportExportPanel providers={[]} onRefresh={onRefresh} />);

    expect(screen.queryByText("Per-provider export")).not.toBeInTheDocument();
  });

  it("exports all providers via unified exportData", async () => {
    const user = userEvent.setup();
    vi.mocked(exportData).mockResolvedValueOnce({
      ok: true,
      value: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: new Date().toISOString(),
        providers: [],
      },
    } as never);

    render(
      <ImportExportPanel providers={mockProviders} onRefresh={onRefresh} />,
    );

    await user.click(screen.getByRole("button", { name: /Export All/i }));

    expect(exportData).toHaveBeenCalledWith({ sections: ["providers"] });
    expect(toast.success).toHaveBeenCalledWith("Registry exported");
  });

  it("exports a single provider via unified exportData", async () => {
    const user = userEvent.setup();
    vi.mocked(exportData).mockResolvedValueOnce({
      ok: true,
      value: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: new Date().toISOString(),
        providers: [],
      },
    } as never);

    render(
      <ImportExportPanel providers={mockProviders} onRefresh={onRefresh} />,
    );

    await user.click(screen.getByRole("button", { name: /Ollama Local/i }));

    expect(exportData).toHaveBeenCalledWith({
      sections: ["providers"],
      filters: { providerIds: ["prov-2"] },
    });
    expect(toast.success).toHaveBeenCalledWith("Exported Ollama Local");
  });

  it("imports unified payload and shows created count", async () => {
    const file = new File([makeUnifiedPayload()], "registry.json", {
      type: "application/json",
    });

    vi.mocked(importData).mockResolvedValueOnce({
      ok: true,
      value: {
        dryRun: false,
        counts: {
          providers: { created: 1, updated: 0, skipped: 0 },
        },
        warnings: [],
      },
    } as never);

    const { container } = render(
      <ImportExportPanel providers={mockProviders} onRefresh={onRefresh} />,
    );
    const fileInput = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;

    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(importData).toHaveBeenCalledTimes(1);
    });

    expect(invalidateProviderRegistryCache).toHaveBeenCalledWith(undefined, {
      silent: true,
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith("Imported: 1 providers");
    expect(fileInput.value).toBe("");
  });

  it("shows updated counts in toast feedback", async () => {
    const file = new File([makeUnifiedPayload()], "registry.json", {
      type: "application/json",
    });

    vi.mocked(importData).mockResolvedValueOnce({
      ok: true,
      value: {
        dryRun: false,
        counts: {
          providers: { created: 1, updated: 2, skipped: 0 },
        },
        warnings: [],
      },
    } as never);

    const { container } = render(
      <ImportExportPanel providers={mockProviders} onRefresh={onRefresh} />,
    );
    const fileInput = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;

    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(importData).toHaveBeenCalledTimes(1);
    });

    expect(toast.success).toHaveBeenCalledWith(
      "Imported: 1 created, 2 updated, 0 skipped",
    );
  });

  it("rejects files larger than 25 MB without reading them", async () => {
    const file = new File(["{}"], "big.json", { type: "application/json" });
    Object.defineProperty(file, "size", { value: 25 * 1024 * 1024 + 1 });
    const textSpy = vi.spyOn(file, "text");

    const { container } = render(
      <ImportExportPanel providers={mockProviders} onRefresh={onRefresh} />,
    );
    fireEvent.change(
      container.querySelector('input[type="file"]') as HTMLInputElement,
      { target: { files: [file] } },
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Import file is too large (max 25 MB)",
      ),
    );
    expect(textSpy).not.toHaveBeenCalled();
    expect(importData).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON and invalid schemas", async () => {
    const { container } = render(
      <ImportExportPanel providers={mockProviders} onRefresh={onRefresh} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    fireEvent.change(input, {
      target: {
        files: [new File(["{nope"], "bad.json", { type: "application/json" })],
      },
    });
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Import file is not valid JSON"),
    );

    fireEvent.change(input, {
      target: {
        files: [
          new File(['{"providers":"x"}'], "bad.json", {
            type: "application/json",
          }),
        ],
      },
    });
    await waitFor(() => expect(importData).not.toHaveBeenCalled());
  });

  it("surfaces server-side import and export failures", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ImportExportPanel providers={mockProviders} onRefresh={onRefresh} />,
    );

    vi.mocked(importData).mockResolvedValueOnce({
      ok: false,
      error: { code: "FORBIDDEN", message: "blocked" },
    } as never);
    fireEvent.change(
      container.querySelector('input[type="file"]') as HTMLInputElement,
      {
        target: {
          files: [
            new File([makeUnifiedPayload()], "ok.json", {
              type: "application/json",
            }),
          ],
        },
      },
    );
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("blocked"));

    vi.mocked(exportData).mockResolvedValueOnce({
      ok: false,
      error: { message: "nope" },
    } as never);
    await user.click(screen.getByRole("button", { name: /Export All/i }));
    expect(toast.error).toHaveBeenCalledWith("nope");

    vi.mocked(exportData).mockRejectedValueOnce(new Error("boom"));
    await user.click(screen.getByRole("button", { name: /Export All/i }));
    expect(toast.error).toHaveBeenCalledWith("boom");

    vi.mocked(exportData).mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    } as never);
    await user.click(screen.getByRole("button", { name: /OpenAI/i }));
    expect(toast.error).toHaveBeenCalledWith("Failed to export provider");

    vi.mocked(exportData).mockRejectedValueOnce("x");
    await user.click(screen.getByRole("button", { name: /OpenAI/i }));
    expect(toast.error).toHaveBeenLastCalledWith("Failed to export provider");
  });
});
