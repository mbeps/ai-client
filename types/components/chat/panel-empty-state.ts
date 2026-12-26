import type { ArtifactData } from "@/types/artifact/artifact-data";

/** Props for the empty state shown when no artifact tab is active in the chat panel. */
export interface PanelEmptyStateProps {
  artifacts: ArtifactData[];
  onOpenArtifactTab?: (artifactId: string) => void;
  canOpenForks?: boolean;
  forkCount?: number;
  onOpenForksTab?: () => void;
  canOpenFiles?: boolean;
  fileCount?: number;
  onOpenFilesTab?: () => void;
}
