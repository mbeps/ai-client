"use client";

import {
  Code2,
  Download,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  PanelRightClose,
  PanelRightOpen,
  Workflow,
} from "lucide-react";
import type React from "react";
import { useCallback, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ArtifactData } from "@/types/artifact/artifact-data";

/**
 * Props for CanvasCard component.
 */
interface CanvasCardProps {
  /** The artifact data to display and toggle. */
  artifact: ArtifactData;
  /** Whether this artifact is currently displayed in the side panel. */
  isOpen?: boolean;
  /** Callback invoked when the user toggles the canvas. */
  onToggle: () => void;
  /** Optional callback invoked when the user clicks the download button. */
  onDownload?: () => void;
  /** Optional message creation timestamp for date display. */
  createdAt?: Date | string;
  /** Optional extra classes. */
  className?: string;
}

/**
 * Maps artifact types to human-readable labels.
 */
export const ARTIFACT_TYPE_LABELS: Record<ArtifactData["type"], string> = {
  markdown: "Document",
  spreadsheet: "Spreadsheet",
  html: "Interactive HTML",
  mermaid: "Diagram",
  ui: "Interactive UI",
};

/**
 * Renders the Lucide icon for a given artifact type with its accent color.
 */
export function renderArtifactIcon(
  type: ArtifactData["type"],
  className = "size-5",
) {
  switch (type) {
    case "spreadsheet":
      return <FileSpreadsheet className={cn(className, "text-emerald-500")} />;
    case "html":
      return <Code2 className={cn(className, "text-amber-500")} />;
    case "mermaid":
      return <Workflow className={cn(className, "text-sky-500")} />;
    case "ui":
      return <LayoutDashboard className={cn(className, "text-violet-500")} />;
    default:
      return <FileText className={cn(className, "text-primary")} />;
  }
}

/**
 * Renders an interactive button/card embedded in assistant responses that used,
 * created, or modified a canvas artifact. Toggles the artifact side panel on click.
 *
 * @param props - Artifact data, open state, and click handlers.
 * @returns An accessible card with icon, title, type label, and Open/Close button.
 * @author Maruf Bepary
 */
export function CanvasCard({
  artifact,
  isOpen = false,
  onToggle,
  onDownload,
  createdAt,
  className,
}: CanvasCardProps) {
  const typeLabel = ARTIFACT_TYPE_LABELS[artifact.type] ?? "Document";

  const formattedDate = useMemo(() => {
    if (!createdAt) return null;
    try {
      const date =
        typeof createdAt === "string" ? new Date(createdAt) : createdAt;
      if (Number.isNaN(date.getTime())) return null;
      return new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(date);
    } catch {
      return null;
    }
  }, [createdAt]);

  const handleCardClick = useCallback(() => {
    onToggle();
  }, [onToggle]);

  const handleButtonClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onToggle();
    },
    [onToggle],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onToggle();
      }
    },
    [onToggle],
  );

  const renderIcon = () => renderArtifactIcon(artifact.type, "size-5");

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${artifact.title || "Canvas Artifact"} canvas card`}
      onClick={handleCardClick}
      onKeyDown={handleKeyDown}
      className={cn(
        "group my-3 flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition-all outline-none",
        "bg-card/70 hover:bg-card focus-visible:ring-ring hover:shadow-xs focus-visible:ring-2 focus-visible:ring-offset-1",
        isOpen
          ? "border-primary/50 bg-accent/20 ring-primary/20 ring-1"
          : "border-border/70 hover:border-border",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
        <div className="border-border/50 bg-background/80 flex size-10 shrink-0 items-center justify-center rounded-lg border shadow-xs">
          {renderIcon()}
        </div>

        <div className="min-w-0 flex-1">
          <h4 className="text-foreground truncate text-sm font-medium">
            {artifact.title || "Untitled Artifact"}
          </h4>
          <p
            className="text-muted-foreground truncate text-xs"
            title={
              formattedDate ? `${typeLabel} • ${formattedDate}` : typeLabel
            }
          >
            <span>{typeLabel}</span>
            {formattedDate && (
              <>
                <span className="text-muted-foreground/40 mx-1.5">•</span>
                <span>{formattedDate}</span>
              </>
            )}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {onDownload && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={`Download ${artifact.title || "artifact"}`}
            onClick={(e) => {
              e.stopPropagation();
              onDownload();
            }}
            className="hover:bg-accent flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium shadow-xs transition-all"
          >
            <Download className="size-3.5" />
            <span className="hidden sm:inline">Download</span>
          </Button>
        )}

        <Button
          type="button"
          size="sm"
          variant={isOpen ? "secondary" : "default"}
          onClick={handleButtonClick}
          className={cn(
            "flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium shadow-xs transition-all",
            !isOpen && "bg-primary text-primary-foreground hover:bg-primary/90",
          )}
        >
          {isOpen ? (
            <>
              <PanelRightClose className="size-3.5" />
              <span>Close</span>
            </>
          ) : (
            <>
              <PanelRightOpen className="size-3.5" />
              <span>Open</span>
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
