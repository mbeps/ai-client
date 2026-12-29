"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { createWorkflow } from "@/actions/workflows/create-workflow";
import { deleteWorkflow } from "@/actions/workflows/delete-workflow";
import { getWorkflow } from "@/actions/workflows/get-workflow";
import { regenerateWebhookSecret } from "@/actions/workflows/regenerate-webhook-secret";
import { updateWorkflow } from "@/actions/workflows/update-workflow";
import { useWorkflowEditorForm } from "@/components/workflows/editor/use-workflow-editor-form";
import { useWorkflowRunDialog } from "@/components/workflows/editor/use-workflow-run-dialog";
import { useWorkflowRuns } from "@/components/workflows/editor/use-workflow-runs";
import {
  autoLayoutWorkflowNodes,
  buildWorkflowPayload,
  createDefaultWorkflowNode,
  hydrateWorkflowFormState,
} from "@/components/workflows/editor/workflow-editor-helpers";
import { ROUTES } from "@/config/routes";
import { useUserModels } from "@/hooks/use-user-models";
import { useWorkflowEditorStore } from "@/lib/store/use-workflow-editor-store";
import {
  extractLoopBodyMap,
  validateAndSortWorkflowGraph,
} from "@/lib/workflows/dag-planner";
import type { UseWorkflowEditorParams } from "@/types/components/workflows/editor/use-workflow-editor";
import type {
  WorkflowNode,
  WorkflowNodeType,
} from "@/types/workflows/workflow";

/**
 * Orchestrates visual DAG workflow graph manipulation, validation, saving, runs, and deletion.
 */
export function useWorkflowEditor({
  id,
  isNew,
  handleApiError,
}: UseWorkflowEditorParams) {
  const router = useRouter();
  const form = useWorkflowEditorForm({ id, isNew, handleApiError });
  const setSelectedNodeId = useWorkflowEditorStore((s) => s.setSelectedNodeId);
  const { models: chatModels, isLoading: isModelsLoading } =
    useUserModels("chat");
  const hasNoModels = !isModelsLoading && chatModels.length === 0;

  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const mountedRef = useRef(true);
  const mutationSyncSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const { runs, isLoadingRuns } = useWorkflowRuns(id, isNew, handleApiError);
  const runDialog = useWorkflowRunDialog({
    workflowId: id,
    requiresFileUpload: form.requiresFileUpload,
    handleApiError,
  });

  const handleAddNode = (
    type: WorkflowNodeType,
    position: { x: number; y: number },
    configuredNode?: WorkflowNode,
  ) => {
    const newNode =
      configuredNode ?? createDefaultWorkflowNode(type, position, form.nodes);
    form.setNodes([...form.nodes, newNode]);
    if (!configuredNode) {
      setSelectedNodeId(newNode.id);
    }
  };

  const handleUpdateNode = (nodeId: string, updates: Partial<WorkflowNode>) => {
    form.setNodes(
      form.nodes.map((node) =>
        node.id === nodeId ? { ...node, ...updates } : node,
      ),
    );
  };

  const handleDeleteNode = (nodeId: string) => {
    form.setNodes(form.nodes.filter((node) => node.id !== nodeId));
    form.setEdges(
      form.edges.filter(
        (edge) => edge.sourceNodeId !== nodeId && edge.targetNodeId !== nodeId,
      ),
    );
  };

  const handleAutoLayout = () => {
    form.setNodes(autoLayoutWorkflowNodes(form.nodes, form.edges));
  };

  const handleRegenerateWebhookSecret = async () => {
    if (isNew) return;
    const res = await regenerateWebhookSecret(id);
    if (!res.ok) {
      handleApiError(res.error, "Failed to regenerate webhook secret");
      return;
    }
    form.setWebhookSecret(res.value.webhookSecret);
    toast.success("Webhook secret regenerated");
  };

  const validateGraphDraft = (): boolean => {
    const seenVars = new Set<string>();
    for (const node of form.nodes) {
      const varName = node.data.variableName?.trim();
      if (!varName) {
        toast.error(`Node "${node.name}" is missing a variable name`);
        return false;
      }
      if (seenVars.has(varName)) {
        toast.error(
          `Duplicate variable name "${varName}" across workflow nodes`,
        );
        return false;
      }
      seenVars.add(varName);
    }
    try {
      validateAndSortWorkflowGraph(form.nodes, form.edges);
      extractLoopBodyMap(form.nodes, form.edges);
      return true;
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Workflow graph contains invalid connections or cycles",
      );
      return false;
    }
  };

  const handleRunDialogOpenChange = (open: boolean) => {
    if (open && !validateGraphDraft()) return;
    runDialog.setRunDialogOpen(open);
  };

  const validateAndBuildPayload = () => {
    if (!form.name.trim()) {
      toast.error("Please enter a workflow name");
      return null;
    }

    if (!validateGraphDraft()) return null;

    const payload = buildWorkflowPayload({
      name: form.name,
      description: form.description,
      globalContext: form.globalContext,
      modelId: form.modelId,
      reasoningEffort: form.reasoningEffort,
      tools: form.tools,
      skillMode: form.skillMode,
      skillIds: form.skillIds,
      knowledgeBaseIds: form.knowledgeBaseIds,
      subagentIds: form.subagentIds,
      requiresFileUpload: form.requiresFileUpload,
      canvasConfig: form.canvasConfig,
      approvalConfig: form.approvalConfig,
      nodes: form.nodes,
      edges: form.edges,
    });

    // Non-owner editors may only submit EDITOR_FIELDS.workflow plus graph nodes/edges.
    const isOwner = (form.access?.role ?? "owner") === "owner";
    if (!isOwner) {
      return {
        name: payload.name,
        description: payload.description,
        globalContext: payload.globalContext,
        reasoningEffort: payload.reasoningEffort,
        requiresFileUpload: payload.requiresFileUpload,
        nodes: payload.nodes,
        edges: payload.edges,
      };
    }

    return payload;
  };

  const syncRemappedGraphIds = async () => {
    const refreshed = await getWorkflow(id).catch(() => null);
    if (refreshed?.ok && refreshed.value && mountedRef.current) {
      form.setNodes(refreshed.value.nodes);
      form.setEdges(refreshed.value.edges);
    }
  };

  const handleSave = async (redirectQuery?: string) => {
    if (isSavingRef.current) return;
    const payload = validateAndBuildPayload();
    if (!payload) return;

    isSavingRef.current = true;
    setIsSaving(true);
    try {
      if (isNew) {
        const res = await createWorkflow(payload);
        if (!res.ok) {
          handleApiError(res.error, "Failed to create workflow");
          return;
        }
        toast.success("Workflow created successfully");
        router.push(
          `${ROUTES.WORKFLOWS.AUTOMATIONS.detail(res.value.id)}${redirectQuery ?? ""}`,
        );
      } else {
        const res = await updateWorkflow(id, payload);
        if (!res.ok) {
          handleApiError(res.error, "Failed to update workflow");
          return;
        }
        await syncRemappedGraphIds();
        toast.success("Workflow updated successfully");
      }
    } catch (err) {
      handleApiError(err, "Failed to save workflow");
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  const handleSaveForBuilderChat = async (): Promise<boolean> => {
    if (isNew) return false;
    const payload = validateAndBuildPayload();
    if (!payload) return false;

    const res = await updateWorkflow(id, payload);
    if (!res.ok) {
      handleApiError(res.error, "Failed to save workflow before chat");
      return false;
    }
    await syncRemappedGraphIds();
    return true;
  };

  const handleCreateDraftForBuilderChat = () => handleSave("?panel=chat");

  const handleWorkflowMutated = async () => {
    if (isNew) return;
    const seq = ++mutationSyncSeqRef.current;
    const res = await getWorkflow(id);
    if (!mountedRef.current || seq !== mutationSyncSeqRef.current) return;
    if (!res.ok) return;
    hydrateWorkflowFormState(res.value, {
      setName: form.setName,
      setDescription: form.setDescription,
      setGlobalContext: form.setGlobalContext,
      setModelId: form.setModelId,
      setReasoningEffort: form.setReasoningEffort,
      setTools: form.setTools,
      setSkillMode: form.setSkillMode,
      setSkillIds: form.setSkillIds,
      setKnowledgeBaseIds: form.setKnowledgeBaseIds,
      setSubagentIds: form.setSubagentIds,
      setRequiresFileUpload: form.setRequiresFileUpload,
      setCanvasConfig: form.setCanvasConfig,
      setApprovalConfig: form.setApprovalConfig,
      setWebhookSecret: form.setWebhookSecret,
      setNodes: form.setNodes,
      setEdges: form.setEdges,
    });
    const hasOverlap = res.value.nodes.some((a, i) =>
      res.value.nodes.some(
        (b, j) =>
          i < j &&
          Math.abs(a.position.x - b.position.x) < 40 &&
          Math.abs(a.position.y - b.position.y) < 40,
      ),
    );
    if (hasOverlap) {
      form.setNodes(autoLayoutWorkflowNodes(res.value.nodes, res.value.edges));
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      const res = await deleteWorkflow(id);
      if (!res.ok) {
        handleApiError(res.error, "Failed to delete workflow");
        return;
      }
      toast.success("Workflow deleted successfully");
      router.push(ROUTES.WORKFLOWS.AUTOMATIONS.path);
    } catch (err) {
      handleApiError(err, "Failed to delete workflow");
    } finally {
      setIsDeleting(false);
    }
  };

  return {
    ...form,
    hasNoModels,
    isSaving,
    isDeleting,
    runs,
    isLoadingRuns,
    ...runDialog,
    setRunDialogOpen: handleRunDialogOpenChange,
    handleAddNode,
    handleUpdateNode,
    handleDeleteNode,
    handleAutoLayout,
    handleRegenerateWebhookSecret,
    handleSave,
    handleCreateDraftForBuilderChat,
    handleSaveForBuilderChat,
    handleWorkflowMutated,
    handleDelete,
  };
}
