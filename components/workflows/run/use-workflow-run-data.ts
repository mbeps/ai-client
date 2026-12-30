"use client";

import { createStateStore, type Spec } from "@json-render/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { getAttachmentUrl } from "@/actions/attachments/get-attachment-url";
import { approveWorkflowRunAction } from "@/actions/workflow-runs/approve-workflow-run";
import { getWorkflowRun } from "@/actions/workflow-runs/get-workflow-run";
import { getWorkflow } from "@/actions/workflows/get-workflow";
import { hasSubmitWorkflowInputAction } from "@/components/chat/generative-ui/input-components";
import { mapRunRowToWorkflowRun } from "@/components/workflows/run/map-run-row-to-workflow-run";
import { ERROR_CODE } from "@/lib/error/error-code";
import { parseGenerativeUISpec } from "@/lib/generative-ui/parse-spec";
import type { WorkflowGateContextValue } from "@/types/components/chat/generative-ui/generative-ui-context";
import type {
  WorkflowNodeRunState,
  WorkflowRunItem,
  WorkflowWithGraph,
} from "@/types/workflows/workflow";

/**
 * Returns whether a JSON-render UI spec includes a workflow input submission action.
 */
function specHasSubmitWorkflowInput(spec: Spec): boolean {
  const elements = spec.elements;
  if (!elements || typeof elements !== "object") return false;
  return Object.values(elements).some((el) => {
    if (!el || typeof el !== "object" || !el.on || typeof el.on !== "object") {
      return false;
    }
    return Object.values(el.on).some((binding) =>
      hasSubmitWorkflowInputAction(binding),
    );
  });
}

/**
 * Loads workflow run metadata, graph definition, and handles approval submissions.
 */
export function useWorkflowRunData(runId: string) {
  const [run, setRun] = useState<WorkflowRunItem | null>(null);
  const [workflow, setWorkflow] = useState<WorkflowWithGraph | null>(null);
  const [nodeStates, setNodeStates] = useState<
    Record<string, WorkflowNodeRunState>
  >({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [isArtifactOpen, setIsArtifactOpen] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isApproving, setIsApproving] = useState(false);
  const [attachmentMeta, setAttachmentMeta] = useState<
    Record<string, { url: string; name: string }>
  >({});
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const nodeStatesRef = useRef(nodeStates);
  nodeStatesRef.current = nodeStates;

  const loadAttachmentUrls = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    const results = await Promise.allSettled(
      ids.map((id) => getAttachmentUrl(id)),
    );
    if (!mountedRef.current) return;
    const meta: Record<string, { url: string; name: string }> = {};
    results.forEach((res, idx) => {
      if (res.status === "fulfilled" && res.value.ok) {
        meta[ids[idx]] = {
          url: res.value.value.url,
          name: res.value.value.name,
        };
      }
    });
    setAttachmentMeta((prev) => ({ ...prev, ...meta }));
  }, []);

  const loadRunData = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setIsLoading(true);
    setLoadError(null);
    try {
      const runRes = await getWorkflowRun(runId);
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      if (!runRes.ok || !runRes.value) {
        if (!runRes.ok && runRes.error.code !== ERROR_CODE.NOT_FOUND) {
          setLoadError(runRes.error.message || "Failed to load workflow run");
        }
        return;
      }

      const mapped = mapRunRowToWorkflowRun(runRes.value);
      const wfRes = await getWorkflow(mapped.workflowId);
      if (!mountedRef.current || requestId !== requestIdRef.current) return;

      if (!wfRes.ok && wfRes.error.code !== ERROR_CODE.NOT_FOUND) {
        setLoadError(wfRes.error.message || "Failed to load workflow");
        return;
      }

      const loadedWorkflow = wfRes.ok && wfRes.value ? wfRes.value : null;
      setRun(mapped);
      setWorkflow(loadedWorkflow);
      setNodeStates(mapped.nodeStates);
      const lastArtifactNode =
        mapped.status === "completed" && loadedWorkflow
          ? [...loadedWorkflow.nodes]
              .reverse()
              .find((n) => Boolean(mapped.nodeStates[n.id]?.artifact))
          : undefined;
      setSelectedNodeId(
        mapped.currentNodeId ??
          lastArtifactNode?.id ??
          loadedWorkflow?.nodes[0]?.id ??
          null,
      );

      const attachmentIds = [
        ...mapped.inputAttachmentIds,
        ...mapped.outputAttachmentIds,
      ];
      void loadAttachmentUrls(attachmentIds);
    } catch (err) {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setLoadError(
          err instanceof Error ? err.message : "Failed to load workflow run",
        );
      }
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [runId, loadAttachmentUrls]);

  useEffect(() => {
    mountedRef.current = true;
    void loadRunData();
    return () => {
      mountedRef.current = false;
    };
  }, [loadRunData]);

  const submitApproval = useCallback(
    async (
      approved: boolean,
      options?: {
        stopRun?: true;
        feedback?: string;
        userInput?: Record<string, unknown>;
        toolDecisions?: Record<string, boolean>;
      },
    ) => {
      if (!run?.currentNodeId) return;
      const submittedNodeId = run.currentNodeId;
      let gateId = nodeStates[submittedNodeId]?.gateId;
      if (!gateId && run.status === "awaiting_tool_approval") {
        const refreshed = await getWorkflowRun(run.id);
        if (refreshed.ok && refreshed.value) {
          const mapped = mapRunRowToWorkflowRun(refreshed.value);
          setRun(mapped);
          setNodeStates(mapped.nodeStates);
          gateId = mapped.nodeStates[submittedNodeId]?.gateId;
        }
      }
      setIsApproving(true);
      try {
        const formattedDecisions = options?.toolDecisions
          ? Object.entries(options.toolDecisions).map(
              ([approvalId, decision]) => ({
                approvalId,
                approved: decision,
              }),
            )
          : undefined;
        const res = await approveWorkflowRunAction({
          runId: run.id,
          nodeId: submittedNodeId,
          gateId,
          approved,
          ...(options?.stopRun === true ? { stopRun: true } : {}),
          feedback: options?.feedback || undefined,
          userInput: options?.userInput,
          toolDecisions: formattedDecisions,
        });
        if (!res.ok) {
          toast.error(res.error.message || "Failed to submit approval");
          return;
        }
        setRun((prev) => {
          if (!prev) return prev;
          const stillAwaitingSameGate =
            (prev.status === "awaiting_review" ||
              prev.status === "awaiting_tool_approval") &&
            prev.currentNodeId === submittedNodeId &&
            (!gateId ||
              nodeStatesRef.current[submittedNodeId]?.gateId === gateId);
          if (!stillAwaitingSameGate) return prev;
          return {
            ...prev,
            status: approved ? "running" : "failed",
          };
        });
        toast.success(
          approved
            ? "Approval submitted — resuming workflow"
            : "Run rejected and stopped",
        );
      } finally {
        setIsApproving(false);
      }
    },
    [nodeStates, run?.currentNodeId, run?.id, run?.status],
  );

  const handleSubmitReview = useCallback(
    async (approved: boolean, feedback?: string) => {
      await submitApproval(approved, { feedback });
    },
    [submitApproval],
  );

  const handleSubmitToolDecisions = useCallback(
    async (approved: boolean, toolDecisions: Record<string, boolean>) => {
      await submitApproval(approved, {
        toolDecisions,
        ...(approved ? {} : { stopRun: true }),
      });
    },
    [submitApproval],
  );

  const handleSubmitWorkflowGate = useCallback(
    async (decision: "approve" | "reject", state: Record<string, unknown>) => {
      await submitApproval(decision === "approve", { userInput: state });
    },
    [submitApproval],
  );

  const currentNodeState = run?.currentNodeId
    ? nodeStates[run.currentNodeId]
    : undefined;
  const isAfterReviewGate =
    run?.status === "awaiting_review" &&
    currentNodeState?.reviewPhase === "after";
  const activeUiArtifact =
    currentNodeState?.artifact?.type === "ui"
      ? currentNodeState.artifact
      : null;
  const activeUiArtifactId = activeUiArtifact?.id ?? null;
  const activeUiArtifactContent = activeUiArtifact?.content ?? null;
  const baseGateKey =
    isAfterReviewGate && activeUiArtifactId && activeUiArtifactContent
      ? `${run.currentNodeId}:${activeUiArtifactId}`
      : null;
  const gateIdForStore = currentNodeState?.gateId ?? "";
  const gateTrackingRef = useRef<{
    baseKey: string | null;
    gateId: string;
    storeKey: string | null;
  }>({ baseKey: null, gateId: "", storeKey: null });

  if (!baseGateKey) {
    gateTrackingRef.current = { baseKey: null, gateId: "", storeKey: null };
  } else if (gateTrackingRef.current.baseKey !== baseGateKey) {
    gateTrackingRef.current = {
      baseKey: baseGateKey,
      gateId: gateIdForStore,
      storeKey: `${baseGateKey}:${gateIdForStore || "pending"}`,
    };
  } else if (gateIdForStore) {
    if (
      gateTrackingRef.current.gateId &&
      gateTrackingRef.current.gateId !== gateIdForStore
    ) {
      gateTrackingRef.current = {
        baseKey: baseGateKey,
        gateId: gateIdForStore,
        storeKey: `${baseGateKey}:${gateIdForStore}`,
      };
    } else if (!gateTrackingRef.current.gateId) {
      gateTrackingRef.current.gateId = gateIdForStore;
    }
  }
  const gateStoreKey = gateTrackingRef.current.storeKey;

  // Keyed strictly on primitive identifiers so unrelated SSE nodeStates updates
  // never recreate the store and wipe unsaved form edits across desktop/mobile mounts.
  const gateStoreState = useMemo(() => {
    if (!gateStoreKey || !activeUiArtifactContent) {
      return { hasInteractiveUiGate: false, stateStore: undefined };
    }
    const parsed = parseGenerativeUISpec(activeUiArtifactContent);
    if (!parsed.ok || !specHasSubmitWorkflowInput(parsed.spec)) {
      return { hasInteractiveUiGate: false, stateStore: undefined };
    }
    return {
      hasInteractiveUiGate: true,
      stateStore: createStateStore(parsed.spec.state ?? {}),
    };
  }, [gateStoreKey, activeUiArtifactContent]);

  const workflowGate = useMemo<WorkflowGateContextValue>(
    () => ({
      active: isAfterReviewGate,
      isSubmitting: isApproving,
      activeArtifactId: gateStoreState.hasInteractiveUiGate
        ? activeUiArtifactId
        : null,
      stateStore: gateStoreState.stateStore,
      onSubmit: handleSubmitWorkflowGate,
    }),
    [
      activeUiArtifactId,
      gateStoreState.hasInteractiveUiGate,
      gateStoreState.stateStore,
      handleSubmitWorkflowGate,
      isAfterReviewGate,
      isApproving,
    ],
  );

  return {
    run,
    setRun,
    workflow,
    nodeStates,
    setNodeStates,
    selectedNodeId,
    setSelectedNodeId,
    isArtifactOpen,
    setIsArtifactOpen,
    isLoading,
    loadError,
    retryLoad: loadRunData,
    isApproving,
    attachmentMeta,
    loadAttachmentUrls,
    handleSubmitReview,
    handleSubmitToolDecisions,
    workflowGate,
    hasInteractiveUiGate: gateStoreState.hasInteractiveUiGate,
  };
}
