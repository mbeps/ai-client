import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { ChatPanelTab } from "@/types/components/chat/use-chat-artifact-panel";

/** Props for the tab bar controlling open artifacts, forks, and files in the chat panel. */
export interface PanelTabBarProps {
  openTabs: ChatPanelTab[];
  activeTabId: string | null;
  allArtifacts: ArtifactData[];
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onOpenArtifactTab: (artifactId: string) => void;
  onOpenNewTab?: () => void;
  onClosePanel: () => void;
  canOpenForks?: boolean;
  forkCount?: number;
  onOpenForksTab?: () => void;
  canOpenFiles?: boolean;
  fileCount?: number;
  onOpenFilesTab?: () => void;
}
