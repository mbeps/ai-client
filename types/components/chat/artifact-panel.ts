import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { ChatPanelTab } from "@/types/components/chat/use-chat-artifact-panel";

/**
 * Props for the ArtifactPanel component.
 * Controls artifact display, navigation, and content updates.
 */
export interface ArtifactPanelProps {
  /** Current artifact to display, or null to hide panel. */
  artifact: ArtifactData | null;

  /** Whether the artifact panel is open. */
  isOpen: boolean;

  /** Callback to close the artifact panel. */
  onClose: () => void;

  /** All artifacts for multi-artifact navigation. */
  artifacts?: ArtifactData[];

  /** Zero-based index of current artifact in the artifacts array. */
  currentIndex?: number;

  /** Callback to navigate to a different artifact by index. */
  onNavigate?: (index: number) => void;

  /** Callback to persist updates to artifact content (e.g., edited spreadsheet). */
  onUpdate?: (newContent: string) => void;

  /** Whether the panel should fill the full width of its container. */
  isFullWidth?: boolean;

  /** Open tabs for tabbed chat sidebar mode. Omit for single-artifact mode. */
  openTabs?: ChatPanelTab[];

  /** Currently active tab ID when openTabs is provided. */
  activeTabId?: string | null;

  /** Callback to activate an open tab. */
  onSelectTab?: (tabId: string) => void;

  /** Callback to close a single tab. */
  onCloseTab?: (tabId: string) => void;

  /** Callback to open (or focus) an artifact tab by artifact ID. */
  onOpenArtifactTab?: (artifactId: string) => void;

  /** Optional Forks panel content rendered when the forks tab is active. */
  forksPanel?: React.ReactNode;

  /** Whether the forks tab can be opened from the tab bar "+" menu. */
  canOpenForks?: boolean;

  /** Total chat count in the current fork group for tab badges. */
  forkCount?: number;

  /** Callback to open a new empty tab. */
  onOpenNewTab?: () => void;

  /** Callback to open or focus the forks tab. */
  onOpenForksTab?: () => void;

  /** Optional Files panel content rendered when the files tab is active. */
  filesPanel?: React.ReactNode;

  /** Whether the files tab can be opened from the tab bar "+" menu. */
  canOpenFiles?: boolean;

  /** Total attachment and asset count for tab badges. */
  fileCount?: number;

  /** Callback to open or focus the files tab. */
  onOpenFilesTab?: () => void;

  /** Optional Scratchpad panel content rendered when a scratchpad tab is active. */
  scratchpadPanel?: React.ReactNode;

  /** Optional Subagent trace panel content rendered when a subagent tab is active. */
  subagentPanel?: React.ReactNode;
}
