"use client";

import type { StateStore } from "@json-render/react";
import { createContext, type ReactNode, useContext, useMemo } from "react";

/** Workflow review gate bridge exposed to interactive UI blocks during a paused run. */
export interface WorkflowGateContextValue {
  active: boolean;
  isSubmitting: boolean;
  activeArtifactId?: string | null;
  stateStore?: StateStore;
  onSubmit: (
    decision: "approve" | "reject",
    state: Record<string, unknown>,
  ) => Promise<void> | void;
}

export interface GenerativeUIContextValue {
  sendMessage?: (prompt: string) => Promise<void> | void;
  isStreaming: boolean;
  workflowGate?: WorkflowGateContextValue;
}

const GenerativeUIContext = createContext<GenerativeUIContextValue>({
  isStreaming: false,
});

const WorkflowGateTargetContext = createContext<boolean>(false);

export interface GenerativeUIProviderProps {
  sendMessage?: (prompt: string) => Promise<void> | void;
  isStreaming?: boolean;
  workflowGate?: WorkflowGateContextValue;
  children: ReactNode;
}

/**
 * Provides chat follow-up dispatch, streaming state, and optional workflow
 * review gate submission bridge to inline and Canvas Generative UI widgets.
 */
export function GenerativeUIProvider({
  sendMessage,
  isStreaming = false,
  workflowGate,
  children,
}: GenerativeUIProviderProps) {
  const value = useMemo(
    () => ({ sendMessage, isStreaming, workflowGate }),
    [sendMessage, isStreaming, workflowGate],
  );

  return (
    <GenerativeUIContext.Provider value={value}>
      {children}
    </GenerativeUIContext.Provider>
  );
}

/**
 * Reads the active chat/workflow action dispatchers and streaming status.
 * Safe to call outside `GenerativeUIProvider`.
 */
export function useGenerativeUIActions(): GenerativeUIContextValue {
  return useContext(GenerativeUIContext);
}

/**
 * Scopes whether a single `DynamicUIBlock` instance is bound to the active
 * workflow review gate artifact, preventing cross-node form submissions.
 */
export function WorkflowGateTargetProvider({
  isTarget,
  children,
}: {
  isTarget: boolean;
  children: ReactNode;
}) {
  return (
    <WorkflowGateTargetContext.Provider value={isTarget}>
      {children}
    </WorkflowGateTargetContext.Provider>
  );
}

/**
 * Returns true only inside the `DynamicUIBlock` bound to the active workflow gate.
 */
export function useIsWorkflowGateTarget(): boolean {
  return useContext(WorkflowGateTargetContext);
}
