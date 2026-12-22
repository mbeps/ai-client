"use client";

import { GitFork, Paperclip } from "lucide-react";
import {
  ARTIFACT_TYPE_LABELS,
  renderArtifactIcon,
} from "@/components/chat/message/canvas-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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

/**
 * Empty state for the chat right sidebar displaying buttons for each
 * currently available tab (files, forks, and thread canvases).
 */
export function PanelEmptyState({
  artifacts,
  onOpenArtifactTab,
  canOpenForks = false,
  forkCount = 0,
  onOpenForksTab,
  canOpenFiles = false,
  fileCount = 0,
  onOpenFilesTab,
}: PanelEmptyStateProps) {
  const showFiles = canOpenFiles && Boolean(onOpenFilesTab);
  const showForks = canOpenForks && Boolean(onOpenForksTab);
  const showArtifacts = artifacts.length > 0 && Boolean(onOpenArtifactTab);
  const hasAnyOption = showFiles || showForks || showArtifacts;

  if (!hasAnyOption) {
    return (
      <div className="text-muted-foreground flex flex-1 items-center justify-center p-6 text-sm">
        No tabs available
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-xs space-y-2">
        <p className="text-muted-foreground mb-3 text-center text-xs font-medium tracking-wider uppercase">
          Open a tab
        </p>

        {showFiles && (
          <Button
            variant="outline"
            className="w-full justify-start gap-2.5"
            onClick={() => onOpenFilesTab?.()}
          >
            <Paperclip className="size-4 shrink-0" />
            <span>Files &amp; assets</span>
            {fileCount > 0 && (
              <Badge
                variant="secondary"
                className="ml-auto px-1.5 py-0 font-mono text-[10px]"
              >
                {fileCount}
              </Badge>
            )}
          </Button>
        )}

        {showForks && (
          <Button
            variant="outline"
            className="w-full justify-start gap-2.5"
            onClick={() => onOpenForksTab?.()}
          >
            <GitFork className="size-4 shrink-0" />
            <span>Fork tree</span>
            {forkCount > 1 && (
              <Badge
                variant="secondary"
                className="ml-auto px-1.5 py-0 font-mono text-[10px]"
              >
                {forkCount}
              </Badge>
            )}
          </Button>
        )}

        {showArtifacts && (
          <div className="space-y-1.5 pt-2">
            <p className="text-muted-foreground px-1 text-[11px] font-medium">
              Thread canvases
            </p>
            {artifacts.map((artifact) => (
              <Button
                key={artifact.id}
                variant="ghost"
                className="hover:border-border w-full justify-start gap-2.5 border border-transparent"
                onClick={() => onOpenArtifactTab?.(artifact.id)}
              >
                {renderArtifactIcon(artifact.type, "size-4 shrink-0")}
                <span className="truncate text-sm font-medium">
                  {artifact.title || "Artifact"}
                </span>
                <span className="text-muted-foreground ml-auto shrink-0 text-[10px]">
                  {ARTIFACT_TYPE_LABELS[artifact.type] ?? artifact.type}
                </span>
              </Button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
