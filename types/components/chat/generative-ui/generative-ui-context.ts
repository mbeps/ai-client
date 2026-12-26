import type { StateStore } from "@json-render/react";
import type { ReactNode } from "react";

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

/** Context value bridging chat messaging and optional workflow review gates to generative UI blocks. */
export interface GenerativeUIContextValue {
  sendMessage?: (prompt: string) => Promise<void> | void;
  isStreaming: boolean;
  workflowGate?: WorkflowGateContextValue;
}

/** Props for `GenerativeUIProvider`, supplying chat callbacks and workflow gate state. */
export interface GenerativeUIProviderProps {
  sendMessage?: (prompt: string) => Promise<void> | void;
  isStreaming?: boolean;
  workflowGate?: WorkflowGateContextValue;
  children: ReactNode;
}
