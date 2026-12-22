import { FORBIDDEN_UI_STATE_KEYS } from "@/config/ui-templates";
import {
  findEnabledUiTemplate,
  touchUiTemplatesLastUsed,
} from "@/lib/chat/resolve-ui-template";
import { expandTemplateSpec } from "@/lib/generative-ui/template-utils";
import { resolveWorkflowTemplateValue } from "@/lib/workflows/compile-template";
import { persistWorkflowArtifact } from "@/lib/workflows/persist-artifact";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { RenderUiNodeData } from "@/types/workflows/workflow";

/** Input parameters for {@link executeRenderUiNode}. */
export interface ExecuteRenderUiNodeParams {
  runId: string;
  nodeId: string;
  nodeName: string;
  stepIndex: number;
  userId: string;
  data: RenderUiNodeData;
  context: Record<string, unknown>;
  currentOutputAttachmentIds: string[];
}

/** Result returned by {@link executeRenderUiNode}. */
export type ExecuteRenderUiNodeResult =
  | {
      status: "completed";
      summary: string;
      artifact: ArtifactData;
      outputAttachmentId?: string;
      currentOutputAttachmentIds: string[];
      state: Record<string, unknown>;
    }
  | {
      status: "failed";
      errorMessage: string;
    };

function resolveBoundState(
  bindings: RenderUiNodeData["stateBindings"],
  context: Record<string, unknown>,
): Record<string, unknown> {
  const boundState: Record<string, unknown> = {};
  for (const binding of bindings) {
    const key = binding.key.trim();
    if (!key || FORBIDDEN_UI_STATE_KEYS.has(key)) continue;
    const resolved = resolveWorkflowTemplateValue(
      binding.valueTemplate,
      context,
    );
    if (resolved !== undefined) {
      boundState[key] = resolved;
    }
  }
  return boundState;
}

/**
 * Deterministically renders a saved `@json-render` UI template using typed
 * upstream workflow state bindings with zero LLM calls, then persists a `.ui.json`
 * snapshot artifact so historical runs and downloads stay immutable.
 */
export async function executeRenderUiNode(
  params: ExecuteRenderUiNodeParams,
): Promise<ExecuteRenderUiNodeResult> {
  const {
    runId,
    nodeId,
    nodeName,
    stepIndex,
    userId,
    data,
    context,
    currentOutputAttachmentIds,
  } = params;

  const templateName = data.templateName.trim();
  if (!templateName) {
    return {
      status: "failed",
      errorMessage: "Render UI node requires a template name.",
    };
  }

  const template = await findEnabledUiTemplate(userId, templateName);
  if (!template) {
    return {
      status: "failed",
      errorMessage: `UI template "${templateName}" is missing or disabled.`,
    };
  }

  const boundState = resolveBoundState(data.stateBindings, context);
  const expanded = expandTemplateSpec(
    template.spec,
    template.defaultState ?? {},
    boundState,
  );
  if (!expanded.ok) {
    return {
      status: "failed",
      errorMessage: `Failed to expand UI template "${template.name}": ${expanded.error}`,
    };
  }

  await touchUiTemplatesLastUsed(userId, [template.id]);

  const artifact: ArtifactData = {
    id: `${runId}-${nodeId}-${stepIndex}`,
    type: "ui",
    title: data.title?.trim() || nodeName || template.name,
    content: JSON.stringify(expanded.spec),
  };

  const persisted = await persistWorkflowArtifact(
    {
      kind: "artifact",
      artifact: { ...artifact },
      stepIndex,
    },
    userId,
    runId,
  );

  const outputAttachmentId = persisted?.attachmentRow.id;
  const nextOutputAttachmentIds = persisted
    ? [...currentOutputAttachmentIds, ...persisted.outputAttachmentIds]
    : currentOutputAttachmentIds;

  return {
    status: "completed",
    summary: `Rendered UI template "${template.name}"`,
    artifact,
    outputAttachmentId,
    currentOutputAttachmentIds: nextOutputAttachmentIds,
    state: (expanded.spec.state ?? {}) as Record<string, unknown>,
  };
}
