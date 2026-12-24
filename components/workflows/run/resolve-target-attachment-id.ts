import type { WorkflowNodeRunState } from "@/types/workflows/workflow";

/** Resolves the attachment ID fallback to preview for a selected node or run inputs. */
export function resolveTargetAttachmentId(
  selectedNodeId: string | null,
  nodeStates: Record<string, WorkflowNodeRunState>,
  inputAttachmentIds?: string[],
): string | null {
  if (selectedNodeId) {
    const state = nodeStates[selectedNodeId];
    if (state?.outputAttachmentId) return state.outputAttachmentId;
  }
  if (inputAttachmentIds && inputAttachmentIds.length > 0) {
    return inputAttachmentIds[0];
  }
  return null;
}
