"use client";

import type { ReactFlowInstance } from "@xyflow/react";
import { create } from "zustand";

/** Zustand store state and actions bridging the active React Flow editor instance. */
interface WorkflowEditorStoreState {
  editorInstance: ReactFlowInstance | null;
  selectedNodeId: string | null;
  builderModelByChatId: Record<string, string | undefined>;
  setEditorInstance: (instance: ReactFlowInstance | null) => void;
  setSelectedNodeId: (nodeId: string | null) => void;
  setBuilderModelId: (chatId: string, modelId: string) => void;
  reset: () => void;
}

/**
 * Minimal Zustand bridge exposing the active `ReactFlowInstance`, selected node ID,
 * and per-thread builder chat model selection outside `<ReactFlow>`.
 */
export const useWorkflowEditorStore = create<WorkflowEditorStoreState>(
  (set) => ({
    editorInstance: null,
    selectedNodeId: null,
    builderModelByChatId: {},
    setEditorInstance: (editorInstance) => set({ editorInstance }),
    setSelectedNodeId: (selectedNodeId) => set({ selectedNodeId }),
    setBuilderModelId: (chatId, modelId) =>
      set((state) =>
        state.builderModelByChatId[chatId] === modelId
          ? state
          : {
              builderModelByChatId: {
                ...state.builderModelByChatId,
                [chatId]: modelId,
              },
            },
      ),
    reset: () =>
      set({
        editorInstance: null,
        selectedNodeId: null,
        builderModelByChatId: {},
      }),
  }),
);
