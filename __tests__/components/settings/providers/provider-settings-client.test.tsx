import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderSettingsClient } from "@/components/settings/providers/provider-settings-client";
import { useProviders } from "@/hooks/use-providers";
import { useUserModels } from "@/hooks/use-user-models";

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: () => ({
      withOptions: () => ({}),
    }),
  },
  useQueryState: () => ["defaults", vi.fn()],
}));

vi.mock("@/hooks/use-providers", () => ({
  useProviders: vi.fn(),
}));

vi.mock("@/hooks/use-user-models", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/hooks/use-user-models")>();
  return {
    ...actual,
    useUserModels: vi.fn(),
  };
});

vi.mock("@/actions/user-settings/get-user-settings", () => ({
  getUserSettings: vi.fn().mockResolvedValue({ ok: true, value: null }),
}));

vi.mock("@/components/settings/providers/default-model-picker", () => ({
  DefaultModelPicker: ({
    chatModels,
    embeddingModels,
  }: {
    chatModels: unknown[];
    embeddingModels: unknown[];
  }) => (
    <div data-testid="default-model-picker">
      chat:{chatModels.length}|emb:{embeddingModels.length}
    </div>
  ),
}));

vi.mock("@/components/settings/providers/provider-list", () => ({
  ProviderList: () => <div data-testid="provider-list" />,
}));
vi.mock("@/components/settings/providers/model-table", () => ({
  ModelTable: () => <div data-testid="model-table" />,
}));
vi.mock("@/components/settings/providers/import-export-panel", () => ({
  ImportExportPanel: () => <div data-testid="import-export-panel" />,
}));

describe("ProviderSettingsClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useProviders).mockReturnValue({
      providers: [],
      isLoading: false,
      error: null,
      isStale: false,
      refresh: vi.fn(),
      invalidate: vi.fn(),
    });
    vi.mocked(useUserModels).mockReturnValue({
      models: [
        {
          id: "c1",
          modelId: "gpt-4o",
          label: "GPT-4o",
          providerName: "OpenAI",
          providerId: "p1",
          modelType: "chat",
          contextWindow: 128000,
          embeddingDimensions: null,
          capTools: true,
          capVision: true,
          capReasoning: false,
          capStructuredOutput: true,
          reasoningEffortFormat: "none",
          isEnabled: true,
          providerIsEnabled: true,
        },
      ],
      rawModels: [
        {
          id: "c1",
          userId: "u1",
          providerId: "p1",
          providerName: "OpenAI",
          providerIsEnabled: true,
          modelId: "gpt-4o",
          label: "GPT-4o",
          modelType: "chat",
          contextWindow: 128000,
          embeddingDimensions: null,
          capTools: true,
          capVision: true,
          capReasoning: false,
          capStructuredOutput: true,
          reasoningEffortFormat: "none",
          modelOptions: null,
          isEnabled: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: "e1",
          userId: "u1",
          providerId: "p1",
          providerName: "OpenAI",
          providerIsEnabled: true,
          modelId: "text-embedding-3-small",
          label: "Emb Small",
          modelType: "embedding",
          contextWindow: 8192,
          embeddingDimensions: 1536,
          capTools: false,
          capVision: false,
          capReasoning: false,
          capStructuredOutput: false,
          reasoningEffortFormat: "none",
          modelOptions: null,
          isEnabled: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      isLoading: false,
      error: null,
      isStale: false,
      refresh: vi.fn(),
      invalidate: vi.fn(),
    });
  });

  it("calls useUserModels only once and derives embeddingModels via useMemo", () => {
    render(<ProviderSettingsClient initialSettings={null} />);

    expect(useUserModels).toHaveBeenCalledTimes(1);
    expect(useUserModels).toHaveBeenCalledWith("chat");
    expect(screen.getByTestId("default-model-picker")).toHaveTextContent(
      "chat:1|emb:1",
    );
  });
});
