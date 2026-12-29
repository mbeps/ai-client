"use client";

import { AlertCircle } from "lucide-react";
import { notFound, useParams } from "next/navigation";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useEffect, useState } from "react";
import { GenerativeUIProvider } from "@/components/chat/generative-ui/generative-ui-context";
import { PageContainer } from "@/components/shared/page-container";
import { EntityDetailSkeleton } from "@/components/skeletons/entity-detail-skeleton";
import { Button } from "@/components/ui/button";
import { ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { WorkflowCanvas } from "@/components/workflows/canvas/workflow-canvas";
import { calculateWorkflowProgress } from "@/components/workflows/run/calculate-workflow-progress";
import { useWorkflowRunArtifacts } from "@/components/workflows/run/use-workflow-run-artifacts";
import { useWorkflowRunData } from "@/components/workflows/run/use-workflow-run-data";
import { useWorkflowRunStream } from "@/components/workflows/run/use-workflow-run-stream";
import { WorkflowRunApprovalBanner } from "@/components/workflows/run/workflow-run-approval-banner";
import { WorkflowRunFilesSection } from "@/components/workflows/run/workflow-run-files-section";
import { WorkflowRunHeader } from "@/components/workflows/run/workflow-run-header";
import {
  WorkflowRunPreviewContent,
  WorkflowRunPreviewPane,
} from "@/components/workflows/run/workflow-run-preview-pane";
import { WorkflowRunTimeline } from "@/components/workflows/run/workflow-run-timeline";

/** Tracks whether the viewport matches the desktop breakpoint (`min-width: 1024px`). */
function useIsDesktopViewport(): boolean {
  const [isDesktop, setIsDesktop] = useState(true);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(min-width: 1024px)");
    const onChange = (event: MediaQueryListEvent) =>
      setIsDesktop(event.matches);
    setIsDesktop(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  return isDesktop;
}

const WORKFLOW_VIEW_MODES = ["graph", "timeline"] as const;

/**
 * Live workflow execution workbench supporting Graph/Timeline views, human review gates, and Canvas previews.
 */
export default function WorkflowRunDetailPage() {
  const params = useParams();
  const workflowId = params.id as string;
  const runId = params.runId as string;
  const [viewMode, setViewMode] = useQueryState(
    "view",
    parseAsStringLiteral(WORKFLOW_VIEW_MODES).withDefault("graph").withOptions({
      shallow: true,
      history: "replace",
    }),
  );
  const isDesktop = useIsDesktopViewport();
  const [isMobilePreviewOpen, setIsMobilePreviewOpen] = useState(false);

  const {
    run,
    setRun,
    workflow,
    nodeStates,
    setNodeStates,
    selectedNodeId,
    setSelectedNodeId,
    isArtifactOpen,
    setIsArtifactOpen,
    isLoading,
    loadError,
    retryLoad,
    isApproving,
    attachmentMeta,
    loadAttachmentUrls,
    handleSubmitReview,
    handleSubmitToolDecisions,
    workflowGate,
    hasInteractiveUiGate,
  } = useWorkflowRunData(runId);

  const { streamError, retryStart } = useWorkflowRunStream({
    runId,
    run,
    workflow,
    setRun,
    setNodeStates,
    setSelectedNodeId,
    setIsArtifactOpen,
    loadAttachmentUrls,
  });

  const { isLoadingArtifact, currentArtifact } = useWorkflowRunArtifacts({
    selectedNodeId,
    nodeStates,
    nodes: workflow?.nodes ?? [],
    inputAttachmentIds: run?.inputAttachmentIds ?? [],
    sharedCanvas: workflow?.canvasConfig?.sharedCanvas ?? true,
  });

  if (isLoading) return <EntityDetailSkeleton />;
  if (loadError && (!run || !workflow)) {
    return (
      <PageContainer className="flex flex-col items-center justify-center gap-4 py-16 text-center">
        <AlertCircle className="text-destructive h-10 w-10" />
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Failed to load workflow run</h2>
          <p className="text-muted-foreground text-sm">{loadError}</p>
        </div>
        <Button type="button" onClick={() => void retryLoad()}>
          Retry
        </Button>
      </PageContainer>
    );
  }
  if (!run || !workflow || run.workflowId !== workflowId) return notFound();

  const currentNode =
    workflow.nodes.find((n) => n.id === run.currentNodeId) ?? null;
  const currentNodeState = run.currentNodeId
    ? nodeStates[run.currentNodeId]
    : undefined;
  const progress = calculateWorkflowProgress(
    run.status,
    nodeStates,
    workflow.nodes.length,
  );
  const errorToShow = streamError || run.errorMessage;
  const isCurrentGateSelected = Boolean(
    run.currentNodeId && selectedNodeId === run.currentNodeId,
  );
  const isFormVisible = isDesktop
    ? Boolean(isArtifactOpen && isCurrentGateSelected)
    : Boolean(isMobilePreviewOpen && isArtifactOpen && isCurrentGateSelected);

  const handleOpenForm = () => {
    if (run.currentNodeId) {
      setSelectedNodeId(run.currentNodeId);
    }
    setIsArtifactOpen(true);
    if (!isDesktop) {
      setIsMobilePreviewOpen(true);
    }
  };

  const handleClosePreview = () => {
    setIsArtifactOpen(false);
    setIsMobilePreviewOpen(false);
  };

  const handleSelectNode = (nodeId: string | null) => {
    setSelectedNodeId(nodeId);
    if (!nodeId) return;
    if (isDesktop) {
      setIsArtifactOpen(true);
      return;
    }
    const clickedNode = workflow.nodes.find((n) => n.id === nodeId);
    const nodeState = nodeStates[nodeId];
    const hasNodePreview =
      Boolean(nodeState?.artifact) ||
      Boolean(nodeState?.outputAttachmentId) ||
      (clickedNode?.type === "manual_trigger" &&
        run.inputAttachmentIds.length > 0);
    if (hasNodePreview) {
      setIsArtifactOpen(true);
      setIsMobilePreviewOpen(true);
    }
  };

  return (
    <GenerativeUIProvider workflowGate={workflowGate}>
      <PageContainer
        variant="full"
        scrollable={false}
        padding="none"
        className="flex h-full w-full min-w-0 flex-col overflow-hidden"
      >
        <WorkflowRunHeader
          workflowId={workflow.id}
          workflowName={workflow.name}
          status={run.status}
          progress={progress}
          dryRun={run.dryRun}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          outputAttachmentIds={run.outputAttachmentIds}
          attachmentMeta={attachmentMeta}
        />

        {errorToShow && (
          <div className="border-destructive/50 bg-destructive/10 text-destructive m-4 flex shrink-0 items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorToShow}</span>
            </div>
            {run.status === "pending" && streamError && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={retryStart}
              >
                Retry
              </Button>
            )}
          </div>
        )}

        <WorkflowRunApprovalBanner
          key={`${run.currentNodeId ?? ""}-${run.status}-${currentNodeState?.gateId ?? ""}`}
          status={run.status}
          currentNode={currentNode}
          nodeState={currentNodeState}
          hasInteractiveUiGate={hasInteractiveUiGate}
          isFormVisible={isFormVisible}
          onOpenForm={handleOpenForm}
          onSubmitReview={handleSubmitReview}
          onSubmitToolDecisions={handleSubmitToolDecisions}
          isSubmitting={isApproving}
        />

        <ResizablePanelGroup
          orientation="horizontal"
          className="min-h-0 w-full min-w-0 flex-1 overflow-hidden"
        >
          <ResizablePanel
            defaultSize={50}
            minSize={30}
            className="flex flex-col overflow-hidden"
          >
            <div className="min-h-0 flex-1 overflow-y-auto">
              {viewMode === "graph" ? (
                <div className="h-full min-h-[500px]">
                  <WorkflowCanvas
                    workflowId={workflow.id}
                    nodes={workflow.nodes}
                    edges={workflow.edges}
                    nodeStates={nodeStates}
                    selectedNodeId={selectedNodeId}
                    onSelectNode={handleSelectNode}
                    readOnly
                  />
                </div>
              ) : (
                <WorkflowRunTimeline
                  nodes={workflow.nodes}
                  nodeStates={nodeStates}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={handleSelectNode}
                />
              )}

              <WorkflowRunFilesSection
                inputAttachmentIds={run.inputAttachmentIds}
                outputAttachmentIds={run.outputAttachmentIds}
                attachmentMeta={attachmentMeta}
              />
            </div>
          </ResizablePanel>

          {isDesktop && (
            <WorkflowRunPreviewPane
              isLoadingArtifact={isLoadingArtifact}
              currentArtifact={currentArtifact}
              isArtifactOpen={isArtifactOpen}
              onCloseArtifact={handleClosePreview}
              selectedNodeId={selectedNodeId}
            />
          )}
        </ResizablePanelGroup>

        {!isDesktop && (
          <Sheet
            open={isMobilePreviewOpen}
            onOpenChange={(open) => {
              setIsMobilePreviewOpen(open);
              setIsArtifactOpen(open);
            }}
          >
            <SheetContent
              side="bottom"
              showCloseButton={!currentArtifact}
              className="flex h-[85dvh] flex-col gap-0 p-0"
            >
              <SheetTitle className="sr-only">Node Canvas Preview</SheetTitle>
              <WorkflowRunPreviewContent
                isLoadingArtifact={isLoadingArtifact}
                currentArtifact={currentArtifact}
                isArtifactOpen={isArtifactOpen}
                onCloseArtifact={handleClosePreview}
                selectedNodeId={selectedNodeId}
              />
            </SheetContent>
          </Sheet>
        )}
      </PageContainer>
    </GenerativeUIProvider>
  );
}
