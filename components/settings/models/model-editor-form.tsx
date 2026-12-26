"use client";

import {
  Binary,
  Layers,
  Save,
  Settings,
  Shield,
  Sliders,
  Sparkles,
} from "lucide-react";
import { parseAsString, useQueryState } from "nuqs";
import { useState } from "react";
import { toast } from "sonner";
import { createModel } from "@/actions/models/create-model";
import { updateModels } from "@/actions/models/update-model";
import {
  ModelCapabilitiesTab,
  ModelConfigurationTab,
  ModelContextTab,
  ModelDetailsTab,
  ModelTypeTab,
} from "@/components/settings/models/model-tab-contents";
import { DangerZoneCard } from "@/components/shared/danger-zone-card";
import {
  SidebarTabs,
  SidebarTabsContent,
  SidebarTabsList,
} from "@/components/shared/sidebar-tabs";
import { Button } from "@/components/ui/button";
import { LoadingSwap } from "@/components/ui/loading-swap";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import type { ModelEditorFormProps } from "@/types/components/settings/models/model-editor-form";
import type { ModelFormState } from "@/types/components/settings/models/model-tab-contents";
import type { AiModelRow } from "@/types/provider/ai-model-row";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";
import type { ReasoningEffortFormat } from "@/types/schemas/providers/provider-registry";

const MIN_CONTEXT_WINDOW = 1;
const MAX_CONTEXT_WINDOW = 10_000_000;
const MIN_EMBEDDING_DIMENSIONS = 1;
const MAX_EMBEDDING_DIMENSIONS = 100_000;

/**
 * Parses and validates a positive integer string within inclusive bounds.
 *
 * @param raw - Raw string input
 * @param min - Minimum inclusive integer
 * @param max - Maximum inclusive integer
 * @returns Validated integer or null when invalid
 * @author Maruf Bepary
 */
function parseBoundedInt(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return null;
  }
  return parsed;
}

/**
 * Constructs initial model form state from an existing model or defaults.
 *
 * @param model - Existing model if editing
 * @param providers - Available providers
 * @returns Initialized ModelFormState
 * @author Maruf Bepary
 */
function buildInitialModelFormState(
  model: AiModelRow | null | undefined,
  providers: AiProviderRow[],
): ModelFormState {
  if (!model) {
    const firstProvider = providers[0];
    return {
      providerId: firstProvider ? firstProvider.id : "",
      modelId: "",
      label: "",
      modelType: "chat",
      contextWindow: "128000",
      embeddingDimensions: "",
      capTools: false,
      capVision: false,
      capReasoning: false,
      capStructuredOutput: false,
      reasoningEffortFormat: "none",
      modelOptions: "",
      isEnabled: true,
    };
  }

  return {
    providerId: model.providerId,
    modelId: model.modelId,
    label: model.label,
    modelType:
      model.modelType === "embedding" || model.modelType === "both"
        ? model.modelType
        : "chat",
    contextWindow: String(model.contextWindow),
    embeddingDimensions: model.embeddingDimensions
      ? String(model.embeddingDimensions)
      : "",
    capTools: Boolean(model.capTools),
    capVision: Boolean(model.capVision),
    capReasoning: Boolean(model.capReasoning),
    capStructuredOutput: Boolean(model.capStructuredOutput),
    reasoningEffortFormat:
      (model.reasoningEffortFormat as ReasoningEffortFormat) ?? "none",
    modelOptions: model.modelOptions ?? "",
    isEnabled: Boolean(model.isEnabled),
  };
}

/**
 * Discriminated result returned when validating and building a model save payload.
 */
type ModelPayloadResult =
  | { ok: true; payload: ReturnType<typeof toModelPayload> }
  | { ok: false; error: string };

/** Shapes validated form values into the create/update action payload. */
function toModelPayload(
  form: ModelFormState,
  contextWindow: number,
  embeddingDimensions: number | null,
  modelOptions: Record<string, unknown> | null,
) {
  return {
    providerId: form.providerId,
    modelId: form.modelId.trim(),
    label: form.label.trim(),
    modelType: form.modelType,
    contextWindow,
    embeddingDimensions,
    capTools: form.capTools,
    capVision: form.capVision,
    capReasoning: form.capReasoning,
    capStructuredOutput: form.capStructuredOutput,
    reasoningEffortFormat: form.reasoningEffortFormat,
    modelOptions,
    isEnabled: form.isEnabled,
  };
}

/**
 * Validates the numeric and JSON fields of the form and builds the action payload.
 *
 * @param form - Current form state
 * @returns The payload, or the first user-facing validation error
 */
function buildModelPayload(form: ModelFormState): ModelPayloadResult {
  const contextWindow = parseBoundedInt(
    form.contextWindow,
    MIN_CONTEXT_WINDOW,
    MAX_CONTEXT_WINDOW,
  );
  if (contextWindow === null) {
    return {
      ok: false,
      error: `Context window must be an integer between ${MIN_CONTEXT_WINDOW} and ${MAX_CONTEXT_WINDOW.toLocaleString()}`,
    };
  }

  let embeddingDimensions: number | null = null;
  const requiresEmbeddingDimension =
    form.modelType === "embedding" || form.modelType === "both";
  if (
    requiresEmbeddingDimension &&
    form.embeddingDimensions.trim().length > 0
  ) {
    embeddingDimensions = parseBoundedInt(
      form.embeddingDimensions,
      MIN_EMBEDDING_DIMENSIONS,
      MAX_EMBEDDING_DIMENSIONS,
    );
    if (embeddingDimensions === null) {
      return {
        ok: false,
        error: `Embedding dimensions must be an integer between ${MIN_EMBEDDING_DIMENSIONS} and ${MAX_EMBEDDING_DIMENSIONS.toLocaleString()}`,
      };
    }
  }

  let modelOptions: Record<string, unknown> | null = null;
  if (form.modelOptions.trim().length > 0) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(form.modelOptions);
    } catch {
      return { ok: false, error: "Invalid JSON format in Model Options" };
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return { ok: false, error: "Model options must be a valid JSON object" };
    }
    modelOptions = parsed as Record<string, unknown>;
  }

  return {
    ok: true,
    payload: toModelPayload(
      form,
      contextWindow,
      embeddingDimensions,
      modelOptions,
    ),
  };
}

/**
 * Model Editor Form component hosting the sidebar tabs:
 * Details, Type, Context, Capabilities, Configuration, and optional Danger Zone.
 * Uses Nuqs for state synchronization of the active tab.
 *
 * @author Maruf Bepary
 */
export function ModelEditorForm({
  model,
  providers,
  onSuccess,
  onDelete,
  isDeleting = false,
}: ModelEditorFormProps) {
  const isEdit = Boolean(model);

  const [tab, setTab] = useQueryState(
    "tab",
    parseAsString.withDefault("details").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  const [form, setForm] = useState<ModelFormState>(() =>
    buildInitialModelFormState(model, providers),
  );
  const [isSaving, setIsSaving] = useState(false);

  const updateField = <K extends keyof ModelFormState>(
    field: K,
    val: ModelFormState[K],
  ) => {
    setForm((prev) => ({ ...prev, [field]: val }));
  };

  const canSave =
    form.providerId.trim().length > 0 &&
    form.modelId.trim().length > 0 &&
    form.label.trim().length > 0 &&
    !isSaving;

  const handleSave = async (): Promise<void> => {
    const built = buildModelPayload(form);
    if (!built.ok) {
      toast.error(built.error);
      return;
    }
    const { payload } = built;

    setIsSaving(true);
    try {
      if (isEdit && model) {
        const res = await updateModels(model.id, {
          label: payload.label,
          modelType: payload.modelType,
          contextWindow: payload.contextWindow,
          embeddingDimensions: payload.embeddingDimensions,
          capTools: payload.capTools,
          capVision: payload.capVision,
          capReasoning: payload.capReasoning,
          capStructuredOutput: payload.capStructuredOutput,
          reasoningEffortFormat: payload.reasoningEffortFormat,
          modelOptions: payload.modelOptions,
          isEnabled: payload.isEnabled,
        });

        if (!res.ok) {
          toast.error(res.error.message || "Failed to update model");
          return;
        }
        toast.success("Model updated");
      } else {
        const res = await createModel(payload);
        if (!res.ok) {
          toast.error(res.error.message || "Failed to create model");
          return;
        }
        toast.success("Model created");
      }

      invalidateProviderRegistryCache();
      onSuccess?.();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save model",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SidebarTabs value={tab} onValueChange={setTab} className="mt-6 w-full">
      <SidebarTabsList
        items={[
          {
            value: "details",
            label: "Details",
            icon: <Settings className="mr-2 h-4 w-4" />,
          },
          {
            value: "type",
            label: "Type",
            icon: <Binary className="mr-2 h-4 w-4" />,
          },
          {
            value: "context",
            label: "Context",
            icon: <Layers className="mr-2 h-4 w-4" />,
          },
          {
            value: "capabilities",
            label: "Capabilities",
            icon: <Sparkles className="mr-2 h-4 w-4" />,
          },
          {
            value: "configuration",
            label: "Configuration",
            icon: <Sliders className="mr-2 h-4 w-4" />,
          },
          ...(isEdit && onDelete
            ? [
                {
                  value: "danger",
                  label: "Danger Zone",
                  icon: <Shield className="mr-2 h-4 w-4" />,
                },
              ]
            : []),
        ]}
      />

      <div className="flex-1 space-y-6">
        <SidebarTabsContent value="details">
          <ModelDetailsTab
            form={form}
            providers={providers}
            isEdit={isEdit}
            onChange={updateField}
          />
        </SidebarTabsContent>

        <SidebarTabsContent value="type">
          <ModelTypeTab form={form} onChange={updateField} />
        </SidebarTabsContent>

        <SidebarTabsContent value="context">
          <ModelContextTab form={form} onChange={updateField} />
        </SidebarTabsContent>

        <SidebarTabsContent value="capabilities">
          <ModelCapabilitiesTab form={form} onChange={updateField} />
        </SidebarTabsContent>

        <SidebarTabsContent value="configuration">
          <ModelConfigurationTab form={form} onChange={updateField} />
        </SidebarTabsContent>

        {isEdit && onDelete && (
          <SidebarTabsContent value="danger">
            <DangerZoneCard
              description="Irreversible actions for this model."
              consequences="Deleting this model will permanently remove it from your available models and providers. This action cannot be undone."
              confirmTitle={`Delete "${model?.label || model?.modelId}"?`}
              confirmDescription="This will permanently delete this model configuration. This cannot be undone."
              onDelete={onDelete}
              isDeleting={isDeleting}
            />
          </SidebarTabsContent>
        )}

        {/* Global Save Button for non-danger tabs */}
        {tab !== "danger" && (
          <div className="flex items-center gap-3 border-t pt-4">
            <Button onClick={handleSave} disabled={!canSave}>
              <LoadingSwap isLoading={isSaving}>
                <div className="flex items-center">
                  <Save className="mr-2 h-4 w-4" />
                  {isEdit ? "Save Changes" : "Create Model"}
                </div>
              </LoadingSwap>
            </Button>
          </div>
        )}
      </div>
    </SidebarTabs>
  );
}
