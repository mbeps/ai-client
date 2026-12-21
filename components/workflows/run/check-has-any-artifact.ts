import type { WorkflowNodeRunState } from "@/types/workflows/workflow";

/** Checks if any workflow node or input produced a previewable artifact. */
export function checkHasAnyArtifact(
  nodeStates: Record<string, WorkflowNodeRunState>,
  inputAttachmentIds?: string[],
): boolean {
  if ((inputAttachmentIds?.length ?? 0) > 0) return true;
  return Object.values(nodeStates).some(
    (s) => Boolean(s.artifact) || Boolean(s.outputAttachmentId),
  );
}
