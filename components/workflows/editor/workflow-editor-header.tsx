"use client";

import { ArrowLeft, Loader2, Save, Workflow } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { WorkflowRunDialog } from "@/components/workflows/editor/workflow-run-dialog";
import { ROUTES } from "@/config/routes";

/** Props for {@link WorkflowEditorHeader}. */
export interface WorkflowEditorHeaderProps {
  isNew: boolean;
  name: string;
  nodeCount: number;
  runDialogOpen: boolean;
  onRunDialogOpenChange: (open: boolean) => void;
  requiresFileUpload: boolean;
  runFiles: File[];
  onRunFilesChange: (files: File[]) => void;
  initialInputJson: string;
  onInitialInputJsonChange: (value: string) => void;
  dryRun: boolean;
  onDryRunChange: (dryRun: boolean) => void;
  onStartRun: () => Promise<void> | void;
  isStartingRun: boolean;
  disabledRun: boolean;
  onSave: () => Promise<void> | void;
  isSaving: boolean;
  disabledSave: boolean;
}

/**
 * Top navigation bar for the visual DAG workflow editor.
 */
export function WorkflowEditorHeader({
  isNew,
  name,
  nodeCount,
  runDialogOpen,
  onRunDialogOpenChange,
  requiresFileUpload,
  runFiles,
  onRunFilesChange,
  initialInputJson,
  onInitialInputJsonChange,
  dryRun,
  onDryRunChange,
  onStartRun,
  isStartingRun,
  disabledRun,
  onSave,
  isSaving,
  disabledSave,
}: WorkflowEditorHeaderProps) {
  const title = isNew ? "New Workflow" : name || "Untitled Workflow";
  const subtitle = isNew
    ? "Design a visual multi-node AI automation"
    : `${nodeCount} node${nodeCount !== 1 ? "s" : ""} in graph`;

  return (
    <div className="border-border bg-background flex items-center border-b px-3 py-2 max-md:flex-wrap max-md:gap-2 md:gap-4 md:px-6 md:py-3">
      <Button asChild variant="ghost" size="icon" className="shrink-0">
        <Link
          href={ROUTES.WORKFLOWS.AUTOMATIONS.path}
          aria-label="Back to automations"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
      </Button>
      <div className="flex items-center gap-3 max-md:min-w-0 max-md:flex-1">
        <div className="bg-primary/10 text-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
          <Workflow className="h-5 w-5" />
        </div>
        <div className="max-md:min-w-0">
          <h1
            title={title}
            className="text-lg leading-tight font-semibold max-md:truncate"
          >
            {title}
          </h1>
          <p className="text-muted-foreground text-xs">{subtitle}</p>
        </div>
      </div>

      <div className="ml-auto flex gap-2 max-md:w-full max-md:flex-wrap max-md:justify-end">
        {!isNew && (
          <WorkflowRunDialog
            open={runDialogOpen}
            onOpenChange={onRunDialogOpenChange}
            requiresFileUpload={requiresFileUpload}
            runFiles={runFiles}
            onRunFilesChange={onRunFilesChange}
            initialInputJson={initialInputJson}
            onInitialInputJsonChange={onInitialInputJsonChange}
            dryRun={dryRun}
            onDryRunChange={onDryRunChange}
            onStartRun={onStartRun}
            isStartingRun={isStartingRun}
            disabled={disabledRun}
          />
        )}
        <Button onClick={() => onSave()} disabled={disabledSave}>
          {isSaving ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Save className="mr-2 h-4 w-4" />
          )}
          Save Workflow
        </Button>
      </div>
    </div>
  );
}
