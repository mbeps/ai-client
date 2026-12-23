"use client";

import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { memo, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getAttachmentArtifact } from "@/actions/attachments/get-attachment-artifact";
import { getAttachmentUrl } from "@/actions/attachments/get-attachment-url";
import type { MarkdownViewFlushFn } from "@/components/chat/artifacts/markdown-view";
import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { PanelEmptyState } from "@/components/chat/panel-empty-state";
import { PanelTabBar } from "@/components/chat/panel-tab-bar";
import type { ChatPanelTab } from "@/components/chat/use-chat-artifact-panel";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { downloadArtifact } from "@/lib/artifacts/download-artifact";
import {
  hasGenerativeUIBlocks,
  prepareMarkdownForCopy,
} from "@/lib/generative-ui/markdown-ui-utils";
import { downloadFile } from "@/lib/utils/download-file";
import type { ArtifactData } from "@/types/artifact/artifact-data";

const MarkdownView = dynamic(
  () => import("./artifacts/markdown-view").then((mod) => mod.MarkdownView),
  { ssr: false },
);
const SpreadsheetView = dynamic(
  () =>
    import("./artifacts/spreadsheet-view").then((mod) => mod.SpreadsheetView),
  { ssr: false },
);
const HtmlView = dynamic(
  () => import("./artifacts/html-view").then((mod) => mod.HtmlView),
  { ssr: false },
);
const UiView = dynamic(
  () => import("./artifacts/ui-view").then((mod) => mod.UiView),
  { ssr: false },
);

function resolveCopyPayload(artifact: ArtifactData): {
  text: string;
  infoMessage: string | null;
} {
  if (artifact.type === "ui") {
    return {
      text: artifact.content,
      infoMessage:
        "Copied UI spec JSON — rendered UI cannot be copied directly",
    };
  }
  if (artifact.type === "markdown") {
    const { text, hadInteractiveUI } = prepareMarkdownForCopy(artifact.content);
    return {
      text,
      infoMessage: hadInteractiveUI
        ? "Copied text — interactive UI blocks were omitted"
        : null,
    };
  }
  return { text: artifact.content, infoMessage: null };
}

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

/**
 * Right-side artifact panel with tabbed views and navigation.
 * Displays Markdown, Spreadsheet, HTML, and Mermaid diagrams in dedicated tabs
 * with responsive layout (full width on mobile, 50% on desktop).
 * Supports multi-artifact navigation, copy-to-clipboard, and file downloads
 * (with format-specific export: .xlsx for spreadsheets, .md/.html/.mmd otherwise).
 * Content updates via spreadsheet editor are persisted back to chat metadata.
 *
 * @param props - Artifact data, panel state, navigation callbacks, and update handler.
 * @returns Side panel with tabbed artifact viewers, copy/download buttons, and navigation.
 * @see MarkdownView for Markdown artifact rendering.
 * @see SpreadsheetView for data table editing.
 * @see HtmlView for HTML iframe display.
 */
export const ArtifactPanel = memo(function ArtifactPanel({
  artifact,
  isOpen,
  onClose,
  artifacts = [],
  currentIndex = 0,
  onNavigate,
  onUpdate,
  isFullWidth = false,
  openTabs,
  activeTabId = null,
  onSelectTab,
  onCloseTab,
  onOpenArtifactTab,
  onOpenNewTab,
  forksPanel,
  canOpenForks = false,
  forkCount = 0,
  onOpenForksTab,
  filesPanel,
  canOpenFiles = false,
  fileCount = 0,
  onOpenFilesTab,
  scratchpadPanel,
  subagentPanel,
}: ArtifactPanelProps) {
  const isTabbedMode = openTabs !== undefined;
  const activeTab = openTabs?.find((t) => t.id === activeTabId) ?? null;
  const isForksTabActive = activeTab?.kind === "forks";
  const isFilesTabActive = activeTab?.kind === "files";
  const isScratchpadTabActive = activeTab?.kind === "scratchpad";
  const isSubagentTabActive = activeTab?.kind === "subagent";
  const [copied, setCopied] = useState(false);
  const markdownFlushRef = useRef<MarkdownViewFlushFn | null>(null);
  const artifactKey = `${artifact?.messageId ?? ""}-${currentIndex}`;
  const [markdownModeState, setMarkdownModeState] = useState<{
    key: string;
    mode: "preview" | "edit";
  }>({ key: artifactKey, mode: "preview" });
  const markdownMode =
    markdownModeState.key === artifactKey ? markdownModeState.mode : "preview";
  const setMarkdownMode = (mode: "preview" | "edit") =>
    setMarkdownModeState({ key: artifactKey, mode });
  const isLatest =
    artifacts.length <= 1 || currentIndex === artifacts.length - 1;
  const isStreamingArtifact = artifact?.messageId === "streaming";
  const isAttachmentBacked = Boolean(artifact?.attachmentId);
  const isEditable = isLatest && !isStreamingArtifact && !isAttachmentBacked;

  const [fetchedArtifacts, setFetchedArtifacts] = useState<
    Record<string, { content: string; error?: string } | undefined>
  >({});
  const fetchingIdsRef = useRef<Set<string>>(new Set());

  const attachmentIdToFetch =
    isOpen && artifact?.attachmentId && !artifact.content
      ? artifact.attachmentId
      : null;

  useEffect(() => {
    if (!attachmentIdToFetch) return;
    if (fetchedArtifacts[attachmentIdToFetch] !== undefined) return;
    if (fetchingIdsRef.current.has(attachmentIdToFetch)) return;

    fetchingIdsRef.current.add(attachmentIdToFetch);
    void getAttachmentArtifact(attachmentIdToFetch)
      .then((res) => {
        setFetchedArtifacts((prev) => ({
          ...prev,
          [attachmentIdToFetch]: res.ok
            ? { content: res.value.content }
            : {
                content: "",
                error: res.error.message || "Failed to load preview",
              },
        }));
      })
      .catch(() => {
        setFetchedArtifacts((prev) => ({
          ...prev,
          [attachmentIdToFetch]: {
            content: "",
            error: "Failed to load preview",
          },
        }));
      })
      .finally(() => {
        fetchingIdsRef.current.delete(attachmentIdToFetch);
      });
  }, [attachmentIdToFetch, fetchedArtifacts]);

  const fetchedEntry = artifact?.attachmentId
    ? fetchedArtifacts[artifact.attachmentId]
    : undefined;
  const resolvedArtifactContent =
    artifact?.attachmentId && !artifact.content
      ? (fetchedEntry?.content ?? "")
      : (artifact?.content ?? "");
  const isAttachmentLoading = Boolean(
    attachmentIdToFetch && fetchedEntry === undefined,
  );
  const attachmentLoadError = fetchedEntry?.error;

  if (!isOpen) return null;

  const hasUiBlocks =
    !isForksTabActive &&
    !isFilesTabActive &&
    !isScratchpadTabActive &&
    !isSubagentTabActive &&
    artifact !== null &&
    artifact.type === "markdown" &&
    hasGenerativeUIBlocks(artifact.content);

  const flushPendingMarkdown = (
    afterFlush?: (flushed: string | null) => void,
  ) => {
    const pending = markdownFlushRef.current?.();
    if (pending) {
      void pending.then((flushed) => afterFlush?.(flushed));
      return;
    }
    afterFlush?.(null);
  };

  const handleCopy = async () => {
    if (!artifact) return;
    try {
      const pending = markdownFlushRef.current?.();
      const flushed = pending ? await pending : null;
      const effectiveArtifact =
        flushed != null ? { ...artifact, content: flushed } : artifact;
      const { text, infoMessage } = resolveCopyPayload(effectiveArtifact);
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (infoMessage) {
        toast.info(infoMessage);
      } else {
        toast.success("Copied to clipboard");
      }
      setTimeout(() => setCopied(false), 2000);
    } catch (_err) {
      toast.error("Failed to copy content");
    }
  };

  const handleDownload = () => {
    if (!artifact) return;
    if (artifact.attachmentId) {
      void getAttachmentUrl(artifact.attachmentId)
        .then((res) => {
          if (!res.ok) {
            toast.error("Failed to download file. Please try again.");
            return;
          }
          return downloadFile(res.value.url, artifact.title);
        })
        .catch(() => {
          toast.error("Failed to download file. Please try again.");
        });
      return;
    }
    flushPendingMarkdown((flushed) => {
      const effectiveArtifact =
        flushed != null ? { ...artifact, content: flushed } : artifact;
      void downloadArtifact(effectiveArtifact);
    });
  };

  const handleClose = () => {
    flushPendingMarkdown(() => {
      onClose();
    });
  };

  const handleNavigate = (nextIndex: number) => {
    flushPendingMarkdown(() => {
      onNavigate?.(nextIndex);
    });
  };

  const handleSwitchToPreview = () => {
    flushPendingMarkdown(() => {
      setMarkdownMode("preview");
    });
  };

  const handleSelectTabWithFlush = (tabId: string) => {
    flushPendingMarkdown(() => {
      onSelectTab?.(tabId);
    });
  };

  const handleCloseTabWithFlush = (tabId: string) => {
    flushPendingMarkdown(() => {
      onCloseTab?.(tabId);
    });
  };

  const handleOpenArtifactTabWithFlush = (artifactId: string) => {
    flushPendingMarkdown(() => {
      onOpenArtifactTab?.(artifactId);
    });
  };

  const handleGoToLatest = () => {
    const latest = artifacts[artifacts.length - 1];
    if (isTabbedMode && latest && onOpenArtifactTab) {
      handleOpenArtifactTabWithFlush(latest.id);
      return;
    }
    void handleNavigate(artifacts.length - 1);
  };

  return (
    <div
      className={`slide-in-from-right animate-in bg-card flex h-full flex-col overflow-hidden border-l shadow-xl transition-all duration-300 md:shadow-none ${
        isFullWidth
          ? "relative w-full"
          : "absolute top-0 right-0 z-50 w-full md:relative md:w-[60%] lg:w-[55%] xl:w-[50%]"
      }`}
    >
      {isTabbedMode && (
        <PanelTabBar
          openTabs={openTabs}
          activeTabId={activeTabId}
          allArtifacts={artifacts}
          onSelectTab={handleSelectTabWithFlush}
          onCloseTab={handleCloseTabWithFlush}
          onOpenArtifactTab={handleOpenArtifactTabWithFlush}
          onOpenNewTab={onOpenNewTab}
          onClosePanel={() => void handleClose()}
          canOpenForks={canOpenForks}
          forkCount={forkCount}
          onOpenForksTab={onOpenForksTab}
          canOpenFiles={canOpenFiles}
          fileCount={fileCount}
          onOpenFilesTab={onOpenFilesTab}
        />
      )}

      {isForksTabActive ? (
        <div className="min-h-0 flex-1 overflow-hidden">{forksPanel}</div>
      ) : isFilesTabActive ? (
        <div className="min-h-0 flex-1 overflow-hidden">{filesPanel}</div>
      ) : isScratchpadTabActive ? (
        <div className="min-h-0 flex-1 overflow-hidden">{scratchpadPanel}</div>
      ) : isSubagentTabActive ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {subagentPanel}
        </div>
      ) : artifact ? (
        <>
          <div className="bg-muted/30 flex shrink-0 items-center justify-between border-b p-3">
            <div className="flex min-w-0 items-center gap-3">
              {!isTabbedMode && artifacts.length > 1 && onNavigate && (
                <div className="bg-background flex items-center overflow-hidden rounded-md border">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 rounded-none border-r"
                        disabled={currentIndex === 0}
                        onClick={() => void handleNavigate(currentIndex - 1)}
                        aria-label="Previous artifact"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Previous artifact</TooltipContent>
                  </Tooltip>
                  <span className="px-2 text-[10px] font-medium tabular-nums">
                    {currentIndex + 1} / {artifacts.length}
                  </span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 rounded-none border-l"
                        disabled={currentIndex === artifacts.length - 1}
                        onClick={() => void handleNavigate(currentIndex + 1)}
                        aria-label="Next artifact"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Next artifact</TooltipContent>
                  </Tooltip>
                </div>
              )}
              <div className="flex min-w-0 flex-col">
                <h3 className="truncate text-sm font-semibold">
                  {artifact.title || "Artifact"}
                </h3>
                <span className="text-muted-foreground text-[10px] leading-none uppercase">
                  {artifact.type}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleCopy}
                    className="text-muted-foreground hover:text-foreground h-8 w-8"
                    aria-label="Copy content"
                  >
                    {copied ? (
                      <Check className="h-4 w-4 text-green-500" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Copy content</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleDownload}
                    className="text-muted-foreground hover:text-foreground h-8 w-8"
                    aria-label="Download file"
                  >
                    <Download className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Download file</TooltipContent>
              </Tooltip>

              {!isTabbedMode && (
                <>
                  <div className="bg-border mx-1 h-4 w-px" />

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => void handleClose()}
                        className="text-muted-foreground hover:text-foreground h-8 w-8"
                        aria-label="Close artifact"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Close</TooltipContent>
                  </Tooltip>
                </>
              )}
            </div>
          </div>

          {!isLatest && (
            <div className="flex shrink-0 items-center justify-between border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-xs text-amber-800 dark:text-amber-300">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  This canvas is read-only. Only the latest canvas can be
                  edited.
                </span>
              </div>
              {(onNavigate || (isTabbedMode && onOpenArtifactTab)) && (
                <button
                  type="button"
                  onClick={handleGoToLatest}
                  className="ml-2 shrink-0 cursor-pointer font-semibold underline underline-offset-2 hover:text-amber-900 dark:hover:text-amber-200"
                >
                  Go to latest
                </button>
              )}
            </div>
          )}

          <div className="bg-muted/5 relative flex-1 overflow-hidden">
            <Tabs value={artifact.type} className="flex h-full w-full flex-col">
              <TabsList className="hidden">
                <TabsTrigger value="markdown">Markdown</TabsTrigger>
                <TabsTrigger value="spreadsheet">Spreadsheet</TabsTrigger>
                <TabsTrigger value="html">HTML</TabsTrigger>
                <TabsTrigger value="mermaid">Mermaid</TabsTrigger>
                <TabsTrigger value="ui">Interactive UI</TabsTrigger>
              </TabsList>

              <TabsContent
                value="markdown"
                className="m-0 flex h-full w-full flex-col border-none p-0 outline-none"
              >
                {isEditable ? (
                  <>
                    {hasUiBlocks && (
                      <div className="bg-muted/20 flex shrink-0 items-center justify-end gap-1 border-b px-3 py-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant={
                            markdownMode === "preview" ? "secondary" : "ghost"
                          }
                          className="h-7 px-2.5 text-xs"
                          onClick={handleSwitchToPreview}
                        >
                          Preview
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={
                            markdownMode === "edit" ? "secondary" : "ghost"
                          }
                          className="h-7 px-2.5 text-xs"
                          onClick={() => setMarkdownMode("edit")}
                        >
                          Edit
                        </Button>
                      </div>
                    )}
                    {hasUiBlocks && markdownMode === "preview" ? (
                      <div className="custom-scrollbar bg-background min-h-0 flex-1 overflow-y-auto p-6">
                        <MarkdownRenderer content={artifact.content} />
                      </div>
                    ) : (
                      <div className="min-h-0 flex-1">
                        <MarkdownView
                          id={`${artifact.messageId}-${currentIndex}`}
                          content={artifact.content}
                          onUpdate={onUpdate}
                          flushRef={markdownFlushRef}
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <div className="custom-scrollbar bg-background h-full w-full overflow-y-auto p-6">
                    <MarkdownRenderer
                      content={artifact.content}
                      isStreaming={isStreamingArtifact}
                    />
                  </div>
                )}
              </TabsContent>

              <TabsContent
                value="spreadsheet"
                className="m-0 h-full w-full cursor-default border-none p-0 outline-none"
              >
                {isAttachmentLoading ? (
                  <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 text-xs">
                    <Loader2 className="size-5 animate-spin" />
                    <span>Loading spreadsheet preview...</span>
                  </div>
                ) : attachmentLoadError ? (
                  <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs">
                    <AlertTriangle className="text-destructive size-5" />
                    <span>{attachmentLoadError}</span>
                  </div>
                ) : (
                  <SpreadsheetView
                    key={`${artifact.messageId ?? "static"}-${artifact.attachmentId ?? currentIndex}`}
                    title={artifact.title}
                    content={resolvedArtifactContent}
                  />
                )}
              </TabsContent>

              <TabsContent
                value="html"
                className="m-0 h-full w-full border-none p-0 outline-none"
              >
                <HtmlView content={artifact.content} />
              </TabsContent>

              <TabsContent
                value="mermaid"
                className="custom-scrollbar m-0 h-full w-full overflow-auto border-none p-6 outline-none"
              >
                <MarkdownRenderer
                  content={`\`\`\`mermaid\n${artifact.content}\n\`\`\``}
                />
              </TabsContent>

              <TabsContent
                value="ui"
                className="m-0 h-full w-full border-none p-0 outline-none"
              >
                <UiView
                  key={`${artifact.id}-${artifactKey}`}
                  artifactId={artifact.id}
                  content={artifact.content}
                />
              </TabsContent>
            </Tabs>
          </div>
        </>
      ) : (
        <PanelEmptyState
          artifacts={artifacts}
          onOpenArtifactTab={handleOpenArtifactTabWithFlush}
          canOpenForks={canOpenForks}
          forkCount={forkCount}
          onOpenForksTab={onOpenForksTab}
          canOpenFiles={canOpenFiles}
          fileCount={fileCount}
          onOpenFilesTab={onOpenFilesTab}
        />
      )}
    </div>
  );
});
