import type { ArtifactData } from "@/types/artifact/artifact-data";

/** Props for {@link WorkflowRunPreviewPane}. */
export interface WorkflowRunPreviewPaneProps {
  isLoadingArtifact: boolean;
  currentArtifact: ArtifactData | null;
  isArtifactOpen: boolean;
  onCloseArtifact: () => void;
  selectedNodeId: string | null;
}
