import type { ArtifactData } from "@/types/artifact/artifact-data";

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
