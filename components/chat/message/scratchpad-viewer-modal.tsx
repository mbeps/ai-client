"use client";

import {
  Check,
  Copy,
  FileCode,
  FileText,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  getScratchpadFilesAction,
  type ScratchpadFile,
} from "@/actions/subagents/get-scratchpad";
import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/**
 * Represents scratchpad viewer modal props.
 *
 * @author Maruf Bepary
 */
export interface ScratchpadViewerModalProps {
  chatId?: string;
  messageId: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactNode;
}

interface ScratchpadFileSidebarProps {
  files: ScratchpadFile[];
  activeFileId: string | null;
  loading: boolean;
  error: string | null;
  onSelect: (fileId: string) => void;
}

function ScratchpadFileSidebar({
  files,
  activeFileId,
  loading,
  error,
  onSelect,
}: ScratchpadFileSidebarProps) {
  if (loading && files.length === 0) {
    return (
      <div className="text-muted-foreground flex flex-col items-center justify-center gap-2 p-8 text-xs">
        <Loader2 className="text-primary h-4 w-4 animate-spin" />
        <span>Loading files...</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="text-destructive p-4 text-center text-xs">{error}</div>
    );
  }
  if (files.length === 0) {
    return (
      <div className="text-muted-foreground p-6 text-center text-xs">
        No scratchpad files recorded for this turn.
      </div>
    );
  }
  return (
    <div className="space-y-0.5 p-1">
      {files.map((file) => {
        const isSelected = file.id === activeFileId;
        return (
          <button
            key={file.id}
            type="button"
            onClick={() => onSelect(file.id)}
            className={cn(
              "flex w-full flex-col gap-1 rounded-md px-2.5 py-2 text-left text-xs transition-colors",
              isSelected
                ? "bg-accent text-accent-foreground font-medium"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <div className="flex items-center gap-1.5 truncate">
              <FileText className="h-3.5 w-3.5 shrink-0 text-purple-600 dark:text-purple-400" />
              <span className="truncate font-mono text-[11px]">
                {file.filePath}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px]">
              <Badge
                variant="outline"
                className="h-3.5 px-1 font-mono text-[9px] uppercase"
              >
                {file.writtenByRole}
              </Badge>
              <span className="text-muted-foreground">v{file.version}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Slide-out sheet drawer for inspecting shared PostgreSQL scratchpad files
 * created by subagents during a message turn.
 *
 * @author Maruf Bepary
 */
export function ScratchpadViewerModal({
  chatId,
  messageId,
  open,
  onOpenChange,
  trigger,
}: ScratchpadViewerModalProps) {
  const [isOpen, setIsOpen] = useState(open ?? false);
  const [files, setFiles] = useState<ScratchpadFile[]>([]);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const requestIdRef = useRef(0);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync controlled open prop with local state
  useEffect(() => {
    if (open !== undefined) {
      setIsOpen(open);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      if (copyTimeoutRef.current !== null) {
        clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  const handleOpenChange = (newOpen: boolean) => {
    setIsOpen(newOpen);
    onOpenChange?.(newOpen);
  };

  const fetchFiles = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    if (!messageId || messageId === "streaming") {
      setFiles([]);
      setSelectedFileId(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = chatId
        ? await getScratchpadFilesAction(chatId, messageId)
        : await getScratchpadFilesAction(messageId);
      if (requestId !== requestIdRef.current) return;
      if (!res.ok) {
        setError(res.error.message || "Failed to load scratchpad files");
        return;
      }
      const result = res.value;
      setFiles(result);
      if (result.length > 0) {
        setSelectedFileId((prev) =>
          prev && result.some((f) => f.id === prev) ? prev : result[0].id,
        );
      } else {
        setSelectedFileId(null);
      }
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setError(
        err instanceof Error ? err.message : "Failed to load scratchpad files",
      );
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [chatId, messageId]);

  // Load files when sheet opens
  useEffect(() => {
    if (isOpen) {
      fetchFiles();
    }
  }, [isOpen, fetchFiles]);

  const activeFile = files.find((f) => f.id === selectedFileId) ?? files[0];

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      toast.success(`Copied ${activeFile.filePath} to clipboard`);
      if (copyTimeoutRef.current !== null) {
        clearTimeout(copyTimeoutRef.current);
      }
      copyTimeoutRef.current = setTimeout(() => {
        copyTimeoutRef.current = null;
        setCopied(false);
      }, 2000);
    } catch {
      toast.error("Failed to copy content");
    }
  };

  return (
    <Sheet open={isOpen} onOpenChange={handleOpenChange}>
      {trigger && <SheetTrigger asChild>{trigger}</SheetTrigger>}
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl md:max-w-3xl lg:max-w-4xl xl:max-w-5xl"
      >
        <SheetHeader className="border-b px-6 py-4">
          <div className="flex items-center justify-between pr-8">
            <div className="flex items-center gap-2">
              <FileCode className="h-5 w-5 text-purple-600 dark:text-purple-400" />
              <SheetTitle className="text-base font-semibold">
                Subagent Scratchpad Files
              </SheetTitle>
              {files.length > 0 && (
                <Badge variant="secondary" className="text-xs">
                  {files.length} {files.length === 1 ? "file" : "files"}
                </Badge>
              )}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={fetchFiles}
              disabled={loading}
              className="text-muted-foreground h-8 gap-1.5 text-xs"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", loading && "animate-spin")}
              />
              Refresh
            </Button>
          </div>
          <SheetDescription className="text-muted-foreground text-xs">
            Intermediate research notes, outlines, and structured documents
            stored during this response turn.
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 divide-x overflow-hidden">
          {/* File sidebar */}
          <div className="bg-muted/20 flex w-1/3 max-w-[260px] min-w-[200px] flex-col">
            <div className="text-muted-foreground flex items-center justify-between border-b px-3 py-2 text-[11px] font-semibold tracking-wider uppercase">
              <span>Files</span>
              {files.length > 0 && (
                <Badge
                  variant="secondary"
                  className="px-1.5 py-0 font-mono text-[10px]"
                >
                  {files.length}
                </Badge>
              )}
            </div>
            <div className="flex-1 overflow-y-auto">
              <ScratchpadFileSidebar
                files={files}
                activeFileId={activeFile?.id ?? null}
                loading={loading}
                error={error}
                onSelect={setSelectedFileId}
              />
            </div>
          </div>

          {/* File content viewer */}
          <div className="bg-background flex min-w-0 flex-1 flex-col">
            {activeFile ? (
              <>
                <div className="bg-muted/10 flex items-center justify-between border-b px-4 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-mono text-xs font-semibold">
                      {activeFile.filePath}
                    </span>
                    <Badge variant="secondary" className="text-[10px]">
                      v{activeFile.version}
                    </Badge>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleCopy}
                    className="h-7 gap-1.5 text-xs"
                  >
                    {copied ? (
                      <Check className="text-success h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copied ? "Copied" : "Copy"}
                  </Button>
                </div>
                <div className="bg-background flex-1 overflow-auto p-6">
                  {activeFile.content.length > 100_000 ? (
                    <>
                      <div className="bg-muted/50 text-muted-foreground mb-3 rounded-md border px-3 py-2 text-xs">
                        Preview truncated at 100,000 characters (full content
                        available via Copy).
                      </div>
                      <pre className="font-mono text-xs break-words whitespace-pre-wrap">
                        {activeFile.content.slice(0, 100_000)}
                      </pre>
                    </>
                  ) : (
                    <MarkdownRenderer content={activeFile.content} />
                  )}
                </div>
              </>
            ) : (
              <div className="text-muted-foreground flex h-full items-center justify-center p-6 text-center text-xs">
                Select a file from the list to preview its contents.
              </div>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
