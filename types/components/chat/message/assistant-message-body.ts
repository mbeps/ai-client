import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { DownloadItem } from "@/types/download/download-item";

/**
 * Represents assistant message body props.
 *
 * @author Maruf Bepary
 */
export interface AssistantMessageBodyProps {
  messageArtifacts: ArtifactData[];
  messageDownloads: DownloadItem[];
  content: string;
  isCanvasOpen?: boolean;
  activeArtifactId?: string | null;
  onToggleArtifact?: (artifact: ArtifactData) => void;
  createdAt?: string | Date;
  isStreaming?: boolean;
  isStopped?: boolean;
  uiSnapshots?: Record<string, string>;
}
