import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockCreateModel,
  mockUpdateModels,
  mockInvalidate,
  mockSetTab,
  mockToastError,
  mockToastSuccess,
} = vi.hoisted(() => ({
  mockCreateModel: vi.fn(),
  mockUpdateModels: vi.fn(),
  mockInvalidate: vi.fn(),
  mockSetTab: vi.fn(),
  mockToastError: vi.fn(),
  mockToastSuccess: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    success: (...args: unknown[]) => mockToastSuccess(...args),
  },
}));

let currentQueryTab = "details";

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: vi.fn().mockReturnValue({
      withOptions: vi.fn().mockReturnValue({}),
    }),
  },
  useQueryState: vi.fn((_key, _options) => [currentQueryTab, mockSetTab]),
}));

vi.mock("@/actions/models/create-model", () => ({
  createModel: (payload: unknown) => mockCreateModel(payload),
}));

vi.mock("@/actions/models/update-model", () => ({
  updateModels: (id: string, payload: unknown) => mockUpdateModels(id, payload),
}));

vi.mock("@/lib/providers/invalidate-provider-registry-cache", () => ({
  invalidateProviderRegistryCache: () => mockInvalidate(),
}));

import { ModelEditorForm } from "@/components/settings/models/model-editor-form";
import type { AiModelRow } from "@/types/provider/ai-model-row";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";

describe("ModelEditorForm", () => {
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
    {
      id: "p2",
      userId: "u1",
      name: "Anthropic",
      baseUrl: "https://api.anthropic.com/v1",
      requiresKey: true,
      isEnabled: true,
      customHeaders: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const dummyModel: AiModelRow = {
    id: "m1",
    userId: "u1",
    providerId: "p1",
    modelId: "openai/gpt-4o",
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
  };

  beforeEach(() => {
    vi.clearAllMocks();
    currentQueryTab = "details";
    mockSetTab.mockImplementation((newTab: string) => {
      currentQueryTab = newTab;
    });
    mockCreateModel.mockResolvedValue({ ok: true, value: { id: "new-m1" } });
    mockUpdateModels.mockResolvedValue({ ok: true, value: {} });
  });

  it("renders side tabs and details tab fields", () => {
    render(<ModelEditorForm providers={dummyProviders} />);

    // Verify all 5 tab triggers exist
    expect(screen.getByRole("tab", { name: /details/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /type/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /context/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /capabilities/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /configuration/i })).toBeInTheDocument();

    // In default Details tab
    expect(screen.getByLabelText("Enabled")).toBeInTheDocument();
    expect(screen.getByLabelText("Model ID")).toBeInTheDocument();
    expect(screen.getByLabelText("Display Label")).toBeInTheDocument();
  });

  it("navigates across tabs and switches with setTab", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<ModelEditorForm providers={dummyProviders} />);

    // Click Type tab
    await user.click(screen.getByRole("tab", { name: /type/i }));
    expect(mockSetTab).toHaveBeenCalledWith("type");

    currentQueryTab = "type";
    rerender(<ModelEditorForm providers={dummyProviders} />);

    const chatRadio = screen.getByRole("radio", { name: /^chat/i });
    const embeddingRadio = screen.getByRole("radio", { name: /^embedding/i });
    const bothRadio = screen.getByRole("radio", { name: /^both/i });
    expect(chatRadio).toBeInTheDocument();
    expect(embeddingRadio).toBeInTheDocument();
    expect(bothRadio).toBeInTheDocument();
    expect(chatRadio).toHaveAttribute("tabIndex", "0");
    expect(embeddingRadio).toHaveAttribute("tabIndex", "-1");

    // Roving ArrowRight -> Embedding, ArrowLeft -> Chat, ArrowLeft wraps -> Both
    chatRadio.focus();
    fireEvent.keyDown(chatRadio, { key: "ArrowRight" });
    expect(embeddingRadio).toHaveAttribute("aria-checked", "true");
    expect(embeddingRadio).toHaveFocus();
    fireEvent.keyDown(embeddingRadio, { key: "ArrowLeft" });
    expect(chatRadio).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(chatRadio, { key: "ArrowLeft" });
    expect(bothRadio).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(bothRadio, { key: "Enter" });
    expect(bothRadio).toHaveAttribute("aria-checked", "true");

    // Switch to Context tab
    currentQueryTab = "context";
    rerender(<ModelEditorForm providers={dummyProviders} />);
    expect(screen.getByLabelText(/context window/i)).toBeInTheDocument();

    // Switch to Capabilities tab
    currentQueryTab = "capabilities";
    rerender(<ModelEditorForm providers={dummyProviders} />);
    expect(screen.getByRole("checkbox", { name: /tool calling/i })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /vision/i })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /reasoning/i })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /structured output/i })).toBeInTheDocument();

    // Switch to Configuration tab
    currentQueryTab = "configuration";
    rerender(<ModelEditorForm providers={dummyProviders} />);
    expect(screen.getByLabelText(/reasoning effort format/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/custom model options/i)).toBeInTheDocument();
  });

  it("creates a model on save", async () => {
    const user = userEvent.setup();
    const onSuccess = vi.fn();
    render(<ModelEditorForm providers={dummyProviders} onSuccess={onSuccess} />);

    // Fill Details
    const modelIdInput = screen.getByLabelText("Model ID");
    const labelInput = screen.getByLabelText("Display Label");
    fireEvent.change(modelIdInput, {
      target: { value: "anthropic/claude-3-7-sonnet" },
    });
    fireEvent.change(labelInput, {
      target: { value: "Claude 3.7 Sonnet" },
    });

    // Click Create Model button
    const submitButton = screen.getByRole("button", { name: /create model/i });
    expect(submitButton).toBeEnabled();
    await user.click(submitButton);

    expect(mockCreateModel).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: "p1",
        modelId: "anthropic/claude-3-7-sonnet",
        label: "Claude 3.7 Sonnet",
        modelType: "chat",
        isEnabled: true,
      }),
    );
    expect(mockInvalidate).toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalled();
  });

  it("updates an existing model on save", async () => {
    const user = userEvent.setup();
    const onSuccess = vi.fn();
    render(
      <ModelEditorForm
        model={dummyModel}
        providers={dummyProviders}
        onSuccess={onSuccess}
        onDelete={vi.fn()}
      />,
    );

    // Danger tab should be present when editing with onRequestDelete
    expect(screen.getByRole("tab", { name: /danger zone/i })).toBeInTheDocument();

    // Model ID input should be disabled
    expect(screen.getByLabelText("Model ID")).toBeDisabled();

    // Update label
    const labelInput = screen.getByLabelText("Display Label");
    fireEvent.change(labelInput, { target: { value: "GPT-4o Updated" } });

    const saveButton = screen.getByRole("button", { name: /save changes/i });
    await user.click(saveButton);

    expect(mockUpdateModels).toHaveBeenCalledWith(
      "m1",
      expect.objectContaining({
        label: "GPT-4o Updated",
      }),
    );
    expect(mockInvalidate).toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalled();
  });

  it("renders and triggers danger zone delete request", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockResolvedValue(undefined);
    currentQueryTab = "danger";
    const { rerender: rerenderDanger } = render(
      <ModelEditorForm
        model={{ ...dummyModel, label: "" }}
        providers={dummyProviders}
        onDelete={onDelete}
      />,
    );
    rerenderDanger(
      <ModelEditorForm
        model={{ ...dummyModel, label: "" }}
        providers={dummyProviders}
        onDelete={onDelete}
      />,
    );

    const deleteBtn = screen.getByRole("button", { name: /^delete$/i });
    expect(deleteBtn).toBeInTheDocument();
    await user.click(deleteBtn);

    const confirmBtn = screen.getAllByRole("button", { name: /^delete$/i });
    await user.click(confirmBtn[confirmBtn.length - 1]);

    expect(onDelete).toHaveBeenCalled();
  });

  it("rejects invalid contextWindow values with toast.error without submitting", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ModelEditorForm model={dummyModel} providers={dummyProviders} />,
    );

    currentQueryTab = "context";
    rerender(<ModelEditorForm model={dummyModel} providers={dummyProviders} />);

    const ctxInput = screen.getByLabelText(/context window/i);
    const saveButton = screen.getByRole("button", { name: /save changes/i });

    for (const bad of ["", "0", "-5", "abc", "12.5", "10000001"]) {
      fireEvent.change(ctxInput, { target: { value: bad } });
      await user.click(saveButton);
      expect(mockUpdateModels).not.toHaveBeenCalled();
      expect(mockToastError).toHaveBeenCalled();
      mockToastError.mockClear();
    }
  });

  it("validates optional embeddingDimensions for embedding/both models", async () => {
    const user = userEvent.setup();
    const embModel: AiModelRow = {
      ...dummyModel,
      modelType: "embedding",
      embeddingDimensions: 1536,
    };
    const { rerender } = render(
      <ModelEditorForm model={embModel} providers={dummyProviders} />,
    );

    currentQueryTab = "context";
    rerender(<ModelEditorForm model={embModel} providers={dummyProviders} />);

    const dimInput = screen.getByLabelText(/embedding dimensions/i);
    const saveButton = screen.getByRole("button", { name: /save changes/i });

    for (const bad of ["0", "-5", "12.5", "100001"]) {
      fireEvent.change(dimInput, { target: { value: bad } });
      await user.click(saveButton);
      expect(mockUpdateModels).not.toHaveBeenCalled();
      expect(mockToastError).toHaveBeenCalled();
      mockToastError.mockClear();
    }

    fireEvent.change(dimInput, { target: { value: "" } });
    await user.click(saveButton);
    expect(mockUpdateModels).toHaveBeenLastCalledWith(
      "m1",
      expect.objectContaining({ embeddingDimensions: null }),
    );

    fireEvent.change(dimInput, { target: { value: "3072" } });
    await user.click(saveButton);
    expect(mockUpdateModels).toHaveBeenLastCalledWith(
      "m1",
      expect.objectContaining({ embeddingDimensions: 3072 }),
    );
  });

  it("validates modelOptions JSON and handles create/update error & catch branches", async () => {
    const user = userEvent.setup();
    const bothModel: AiModelRow = {
      ...dummyModel,
      modelType: "both",
      reasoningEffortFormat: null as any,
    };
    const { rerender } = render(
      <ModelEditorForm model={bothModel} providers={dummyProviders} />,
    );

    currentQueryTab = "configuration";
    rerender(<ModelEditorForm model={bothModel} providers={dummyProviders} />);

    const optionsInput = screen.getByLabelText(/custom model options/i);
    const saveButton = screen.getByRole("button", { name: /save changes/i });

    // Non-object JSON array
    fireEvent.change(optionsInput, { target: { value: "[1,2]" } });
    await user.click(saveButton);
    expect(mockToastError).toHaveBeenCalledWith(
      "Model options must be a valid JSON object",
    );

    // Invalid JSON syntax
    fireEvent.change(optionsInput, { target: { value: "{bad" } });
    await user.click(saveButton);
    expect(mockToastError).toHaveBeenCalledWith(
      "Invalid JSON format in Model Options",
    );

    // Valid JSON object + updateModels !ok + Error throw + non-Error throw
    fireEvent.change(optionsInput, { target: { value: '{"temp":0.5}' } });
    mockUpdateModels.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    await user.click(saveButton);
    expect(mockToastError).toHaveBeenCalledWith("Failed to update model");

    mockUpdateModels.mockRejectedValueOnce(new Error("Update boom"));
    await user.click(saveButton);
    expect(mockToastError).toHaveBeenCalledWith("Update boom");

    mockUpdateModels.mockRejectedValueOnce("raw");
    await user.click(saveButton);
    expect(mockToastError).toHaveBeenCalledWith("Failed to save model");

    // Empty providers + createModel !ok
    currentQueryTab = "details";
    const { unmount } = render(<ModelEditorForm providers={[]} />);
    unmount();
    render(<ModelEditorForm providers={dummyProviders} />);
    const modelIdInputs = screen.getAllByLabelText("Model ID");
    const labelInputs = screen.getAllByLabelText("Display Label");
    fireEvent.change(modelIdInputs[modelIdInputs.length - 1], {
      target: { value: "m-new" },
    });
    fireEvent.change(labelInputs[labelInputs.length - 1], {
      target: { value: "M New" },
    });
    mockCreateModel.mockResolvedValueOnce({
      ok: false,
      error: { message: "" },
    });
    const createButtons = screen.getAllByRole("button", {
      name: /create model/i,
    });
    await user.click(createButtons[createButtons.length - 1]);
    expect(mockToastError).toHaveBeenCalledWith("Failed to create model");
  });
});
