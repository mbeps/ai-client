"use client";

import { useRealtime } from "inngest/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { getWorkflowRun } from "@/actions/workflow-runs/get-workflow-run";
import { getWorkflowRunRealtimeToken } from "@/actions/workflow-runs/get-workflow-run-realtime-token";
import { startWorkflowRunAction } from "@/actions/workflow-runs/start-workflow-run";
import { applyNodeCompleteToNode } from "@/components/workflows/run/apply-node-complete-to-node";
import { applyNodeSkippedEvent } from "@/components/workflows/run/apply-node-skipped-event";
import { applyNodeStartEvent } from "@/components/workflows/run/apply-node-start-event";
import { applyReviewRequiredToNode } from "@/components/workflows/run/apply-review-required-to-node";
import { applyToolApprovalRequiredToNode } from "@/components/workflows/run/apply-tool-approval-required-to-node";
import { applyToolCallToNode } from "@/components/workflows/run/apply-tool-call-to-node";
import { applyToolResultToNode } from "@/components/workflows/run/apply-tool-result-to-node";
import { mapRunRowToWorkflowRun } from "@/components/workflows/run/map-run-row-to-workflow-run";
import { useApiError } from "@/hooks/use-api-error";
import { getRealtimeApiBaseUrl } from "@/lib/inngest/realtime-url";
import {
  type WorkflowStreamEvent,
  workflowRunChannel,
} from "@/lib/inngest/workflow-run-channel";
import type {
  WorkflowNodeRunState,
  WorkflowRunItem,
  WorkflowWithGraph,
} from "@/types/workflows/workflow";

/** Params for {@link useWorkflowRunStream}. */
export interface UseWorkflowRunStreamParams {
  runId: string;
  run: WorkflowRunItem | null;
  workflow: WorkflowWithGraph | null;
  setRun: React.Dispatch<React.SetStateAction<WorkflowRunItem | null>>;
  setNodeStates: React.Dispatch<
    React.SetStateAction<Record<string, WorkflowNodeRunState>>
  >;
  setSelectedNodeId: (nodeId: string | null) => void;
  setIsArtifactOpen?: (open: boolean) => void;
  loadAttachmentUrls: (ids: string[]) => Promise<void>;
}

function reduceWorkflowStreamEvent(
  event: WorkflowStreamEvent,
  activeNodeRef: React.MutableRefObject<string | null>,
  setRun: React.Dispatch<React.SetStateAction<WorkflowRunItem | null>>,
  setNodeStates: React.Dispatch<
    React.SetStateAction<Record<string, WorkflowNodeRunState>>
  >,
  setSelectedNodeId: (nodeId: string | null) => void,
  setIsArtifactOpen: ((open: boolean) => void) | undefined,
  loadAttachmentUrls: (ids: string[]) => Promise<void>,
  setStreamError: (msg: string | null) => void,
  handleApiError: (err: unknown) => boolean,
) {
  switch (event.type) {
    case "workflow-start":
      setRun((prev) => (prev ? { ...prev, status: "running" } : prev));
      break;
    case "workflow-node-start":
      activeNodeRef.current = event.nodeId;
      setNodeStates((prev) => applyNodeStartEvent(prev, event.nodeId));
      setRun((prev) =>
        prev
          ? { ...prev, status: "running", currentNodeId: event.nodeId }
          : prev,
      );
      setSelectedNodeId(event.nodeId);
      break;
    case "workflow-node-skipped":
      setNodeStates((prev) => applyNodeSkippedEvent(prev, event.nodeId));
      break;
    case "tool-call": {
      const targetId = event.nodeId ?? activeNodeRef.current;
      if (targetId) {
        setNodeStates((prev) => applyToolCallToNode(prev, targetId, event));
      }
      break;
    }
    case "tool-result": {
      const targetId = event.nodeId ?? activeNodeRef.current;
      if (targetId) {
        setNodeStates((prev) => applyToolResultToNode(prev, targetId, event));
      }
      break;
    }
    case "workflow-review-required":
      setNodeStates((prev) =>
        applyReviewRequiredToNode(
          prev,
          event.nodeId,
          event.reviewPhase,
          event.gateId,
        ),
      );
      setRun((prev) =>
        prev
          ? {
              ...prev,
              status: "awaiting_review",
              currentNodeId: event.nodeId,
            }
          : prev,
      );
      setSelectedNodeId(event.nodeId);
      if (event.reviewPhase === "after") {
        setIsArtifactOpen?.(true);
      }
      break;
    case "workflow-tool-approval-required":
      setNodeStates((prev) =>
        applyToolApprovalRequiredToNode(prev, event.nodeId, event.approvals),
      );
      setRun((prev) =>
        prev
          ? {
              ...prev,
              status: "awaiting_tool_approval",
              currentNodeId: event.nodeId,
            }
          : prev,
      );
      setSelectedNodeId(event.nodeId);
      break;
    case "workflow-node-complete":
      setNodeStates((prev) =>
        applyNodeCompleteToNode(prev, event.nodeId, event.state),
      );
      if (event.outputAttachmentIds?.length) {
        void loadAttachmentUrls(event.outputAttachmentIds);
      }
      break;
    case "workflow-complete":
      setRun((prev) =>
        prev
          ? {
              ...prev,
              status: "completed",
              currentNodeId: null,
              outputAttachmentIds: event.outputAttachmentIds,
            }
          : prev,
      );
      void loadAttachmentUrls(event.outputAttachmentIds);
      toast.success("Workflow run completed");
      break;
    case "error": {
      const targetId = event.nodeId ?? activeNodeRef.current;
      if (targetId) {
        setNodeStates((prev) =>
          applyNodeCompleteToNode(prev, targetId, {
            ...prev[targetId],
            status: "failed",
            errorMessage: event.message,
          }),
        );
      }
      setStreamError(event.message);
      setRun((prev) =>
        prev
          ? { ...prev, status: "failed", errorMessage: event.message }
          : prev,
      );
      handleApiError(
        event.code
          ? { code: event.code, message: event.message }
          : new Error(event.message),
      );
      break;
    }
  }
}

/**
 * Auto-starts pending runs and subscribes to Inngest Realtime `workflow:${runId}` progress events.
 */
export function useWorkflowRunStream({
  runId,
  run,
  workflow,
  setRun,
  setNodeStates,
  setSelectedNodeId,
  setIsArtifactOpen,
  loadAttachmentUrls,
}: UseWorkflowRunStreamParams) {
  const { handleApiError } = useApiError();
  const [streamError, setStreamError] = useState<string | null>(null);
  const activeNodeRef = useRef<string | null>(null);
  const processedMessagesRef = useRef(new WeakSet<object>());
  const prevRunIdRef = useRef(runId);
  const hasStartedRef = useRef(false);
  const autoStartAttemptedRef = useRef(false);
  const currentRunIdRef = useRef(runId);
  currentRunIdRef.current = runId;

  const isExecutionActive =
    run?.id === runId &&
    (run.status === "pending" ||
      run.status === "running" ||
      run.status === "awaiting_review" ||
      run.status === "awaiting_tool_approval");

  useEffect(() => {
    void runId;
    activeNodeRef.current = null;
    processedMessagesRef.current = new WeakSet();
    hasStartedRef.current = false;
    autoStartAttemptedRef.current = false;
    setStreamError(null);
  }, [runId]);

  const startRun = useCallback((targetRunId: string) => {
    if (hasStartedRef.current) return;
    hasStartedRef.current = true;
    setStreamError(null);
    void startWorkflowRunAction(targetRunId)
      .then((res) => {
        if (currentRunIdRef.current !== targetRunId) return;
        if (!res.ok) {
          hasStartedRef.current = false;
          setStreamError(res.error.message || "Failed to start workflow run");
        }
      })
      .catch((err) => {
        if (currentRunIdRef.current !== targetRunId) return;
        hasStartedRef.current = false;
        setStreamError(
          err instanceof Error ? err.message : "Failed to start workflow run",
        );
      });
  }, []);

  useEffect(() => {
    if (
      !run ||
      !workflow ||
      run.id !== runId ||
      run.status !== "pending" ||
      autoStartAttemptedRef.current
    ) {
      return;
    }
    autoStartAttemptedRef.current = true;
    startRun(run.id);
  }, [runId, run, workflow, startRun]);

  const retryStart = useCallback(() => {
    if (!run || !workflow || run.status !== "pending") return;
    startRun(run.id);
  }, [run, workflow, startRun]);

  const fetchToken = useCallback(async () => {
    if (!runId) throw new Error("No runId");
    const res = await getWorkflowRunRealtimeToken(runId);
    if (!res.ok) throw new Error(res.error.message);
    return res.value;
  }, [runId]);

  const apiBaseUrl = useMemo(() => getRealtimeApiBaseUrl(), []);

  const { messages, error, connectionStatus } = useRealtime({
    channel: runId ? workflowRunChannel({ runId }) : undefined,
    topics: ["progress"] as const,
    token: fetchToken,
    enabled: Boolean(runId && isExecutionActive),
    historyLimit: null,
    pauseOnHidden: false,
    apiBaseUrl,
  });

  const reconcileFromDb = useCallback(async (): Promise<boolean> => {
    if (!runId) return false;
    try {
      const res = await getWorkflowRun(runId);
      if (currentRunIdRef.current !== runId) return true;
      if (!res.ok || !res.value) return false;

      const mapped = mapRunRowToWorkflowRun(res.value);
      setRun(mapped);
      setNodeStates(mapped.nodeStates);
      if (mapped.status === "completed") {
        if (mapped.outputAttachmentIds.length > 0) {
          void loadAttachmentUrls(mapped.outputAttachmentIds);
        }
        return true;
      }
      if (mapped.status === "failed") {
        if (mapped.errorMessage) {
          setStreamError(mapped.errorMessage);
        }
        return true;
      }
    } catch {
      // Ignore transient reconciliation errors
    }
    return false;
  }, [runId, setRun, setNodeStates, loadAttachmentUrls]);

  useEffect(() => {
    if (!error || !isExecutionActive) return;
    let cancelled = false;
    void reconcileFromDb().then((settled) => {
      if (cancelled || settled) return;
      const errMsg =
        error instanceof Error ? error.message : "Workflow stream error";
      setStreamError(errMsg);
    });
    return () => {
      cancelled = true;
    };
  }, [error, isExecutionActive, reconcileFromDb]);

  useEffect(() => {
    if (!isExecutionActive || !runId) return;
    let cancelled = false;
    let inFlight = false;

    const runCheck = () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      void reconcileFromDb().finally(() => {
        inFlight = false;
      });
    };

    if (connectionStatus === "open") {
      runCheck();
    }
    const timer = setInterval(runCheck, 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isExecutionActive, runId, connectionStatus, reconcileFromDb]);

  useEffect(() => {
    if (prevRunIdRef.current !== runId) {
      prevRunIdRef.current = runId;
      processedMessagesRef.current = new WeakSet();
    }
    for (const msg of messages.all) {
      if (!msg || typeof msg !== "object") continue;
      if (processedMessagesRef.current.has(msg)) continue;
      processedMessagesRef.current.add(msg);
      if (msg.data) {
        reduceWorkflowStreamEvent(
          msg.data as WorkflowStreamEvent,
          activeNodeRef,
          setRun,
          setNodeStates,
          setSelectedNodeId,
          setIsArtifactOpen,
          loadAttachmentUrls,
          setStreamError,
          handleApiError,
        );
      }
    }
  }, [
    runId,
    messages.all,
    setRun,
    setNodeStates,
    setSelectedNodeId,
    setIsArtifactOpen,
    loadAttachmentUrls,
    handleApiError,
  ]);

  return { streamError, retryStart };
}
