"use client";

import { createContext, type ReactNode, useContext, useMemo } from "react";
import type {
  GenerativeUIContextValue,
  GenerativeUIProviderProps,
} from "@/types/components/chat/generative-ui/generative-ui-context";

const GenerativeUIContext = createContext<GenerativeUIContextValue>({
  isStreaming: false,
});

const WorkflowGateTargetContext = createContext<boolean>(false);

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
