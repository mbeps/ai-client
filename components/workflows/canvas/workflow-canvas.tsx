"use client";

import {
  Background,
  type Connection,
  Controls,
  type Edge,
  MiniMap,
  type Node,
  type OnEdgesChange,
  type OnNodesChange,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  LayoutGrid,
  PanelRightClose,
  PanelRightOpen,
  Play,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { WorkflowCanvasNodeData } from "@/components/workflows/canvas/base-workflow-node";
import { WORKFLOW_NODE_TYPES } from "@/components/workflows/canvas/node-types";
import {
  applyReactFlowNodesChanges,
  mapConnectedEdges,
  toReactFlowEdges,
  toReactFlowNodes,
} from "@/components/workflows/canvas/workflow-canvas-helpers";
import { WorkflowRightPanel } from "@/components/workflows/canvas/workflow-right-panel";
import { WorkflowBuilderChat } from "@/components/workflows/editor/workflow-builder-chat";
import {
  createAgentWorkflowNode,
  createDefaultWorkflowNode,
} from "@/components/workflows/editor/workflow-editor-helpers";
import { useWorkflowEditorStore } from "@/lib/store/use-workflow-editor-store";
import { cn } from "@/lib/utils";
import type { Agent } from "@/types/agent/agent";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { Skill } from "@/types/skill/skill";
import type {
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeRunState,
  WorkflowNodeType,
} from "@/types/workflows/workflow";

/** Props for {@link WorkflowCanvas}. */
export interface WorkflowCanvasProps {
  workflowId: string;
  webhookSecret?: string | null;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  onNodesChange?: (nodes: WorkflowNode[]) => void;
  onEdgesChange?: (edges: WorkflowEdge[]) => void;
  onAddNode?: (
    type: WorkflowNodeType,
    position: { x: number; y: number },
    configuredNode?: WorkflowNode,
  ) => void;
  onUpdateNode?: (nodeId: string, updates: Partial<WorkflowNode>) => void;
  onDeleteNode?: (nodeId: string) => void;
  onAutoLayout?: () => void;
  onRunWorkflow?: () => void;
  onRegenerateWebhookSecret?: () => Promise<void> | void;
  requiresFileUpload?: boolean;
  onRequiresFileUploadChange?: (requires: boolean) => void;
  nodeStates?: Record<string, WorkflowNodeRunState>;
  mcpServers?: McpServer[];
  knowledgebases?: Knowledgebase[];
  skills?: Skill[];
  agents?: Agent[];
  selectedNodeId?: string | null;
  onSelectNode?: (nodeId: string | null) => void;
  readOnly?: boolean;
  isNew?: boolean;
  onBeforeBuilderChatSend?: () => Promise<boolean> | boolean;
  onCreateDraftForBuilderChat?: () => Promise<void> | void;
  onWorkflowMutated?: () => Promise<void> | void;
  panelMode?: "build" | "chat";
  onPanelModeChange?: (mode: "build" | "chat") => void;
}

function useWorkflowCanvasHandlers(params: {
  readOnly: boolean;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  rfNodes: Node<WorkflowCanvasNodeData>[];
  rfEdges: Edge[];
  measuredRef: React.RefObject<
    Map<string, { width?: number; height?: number }>
  >;
  instance: ReturnType<typeof useReactFlow>;
  onNodesChange?: (nodes: WorkflowNode[]) => void;
  onEdgesChange?: (edges: WorkflowEdge[]) => void;
  onAddNode?: WorkflowCanvasProps["onAddNode"];
  setSelectedNodeId: (nodeId: string | null) => void;
  setSelectedEdgeIds: (ids: Set<string>) => void;
}) {
  const {
    readOnly,
    nodes,
    edges,
    rfNodes,
    rfEdges,
    measuredRef,
    instance,
    onNodesChange,
    onEdgesChange,
    onAddNode,
    setSelectedNodeId,
    setSelectedEdgeIds,
  } = params;

  const handleRfNodesChange: OnNodesChange<Node<WorkflowCanvasNodeData>> = (
    changeset,
  ) => {
    if (readOnly || !onNodesChange) return;
    const updated = changeset.applyTo(rfNodes);
    for (const rfNode of updated) {
      if (rfNode.measured) {
        measuredRef.current.set(rfNode.id, rfNode.measured);
      }
    }
    const nextNodes = applyReactFlowNodesChanges(nodes, updated);
    if (nextNodes) onNodesChange(nextNodes);
  };

  const handleRfEdgesChange: OnEdgesChange<Edge> = (changeset) => {
    const updated = changeset.applyTo(rfEdges);
    setSelectedEdgeIds(
      new Set(updated.filter((e) => e.selected).map((e) => e.id)),
    );
    if (readOnly || !onEdgesChange) return;
    const keepIds = new Set(updated.map((e) => e.id));
    if (keepIds.size !== edges.length) {
      onEdgesChange(edges.filter((e) => keepIds.has(e.id)));
    }
  };

  const handleConnect = (connection: Connection) => {
    if (
      readOnly ||
      !onEdgesChange ||
      !connection.source ||
      !connection.target ||
      connection.source === connection.target
    ) {
      return;
    }
    onEdgesChange(mapConnectedEdges(connection, rfEdges));
  };

  const getDropPosition = () => {
    const offset = (nodes.length % 5) * 28;
    const center = instance.screenToFlowPosition({
      x: typeof window !== "undefined" ? window.innerWidth / 2 : 400,
      y: typeof window !== "undefined" ? window.innerHeight / 2 : 300,
    });
    return {
      x: Math.round(center.x + offset),
      y: Math.round(center.y + offset),
    };
  };

  const handleAddNode = (type: WorkflowNodeType) => {
    const position = getDropPosition();
    const created = createDefaultWorkflowNode(type, position, nodes);
    onAddNode?.(type, position, created);
    setSelectedNodeId(created.id);
  };

  const handleAddAgentNode = (agent: Agent) => {
    const position = getDropPosition();
    const created = createAgentWorkflowNode(agent, position, nodes);
    onAddNode?.("ai_step", position, created);
    setSelectedNodeId(created.id);
  };

  return {
    handleRfNodesChange,
    handleRfEdgesChange,
    handleConnect,
    handleAddNode,
    handleAddAgentNode,
  };
}

function WorkflowCanvasOverlayPanels(props: {
  readOnly: boolean;
  panelOpen: boolean;
  hasManualTrigger: boolean;
  onAutoLayout?: () => void;
  onToggleDesktopPanel: () => void;
  onOpenMobilePanel: () => void;
  onRunWorkflow?: () => void;
}) {
  const {
    readOnly,
    panelOpen,
    hasManualTrigger,
    onAutoLayout,
    onToggleDesktopPanel,
    onOpenMobilePanel,
    onRunWorkflow,
  } = props;
  if (readOnly) return null;

  return (
    <>
      <Panel position="top-right" className="flex items-center gap-2">
        {onAutoLayout && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onAutoLayout}
          >
            <LayoutGrid className="mr-1.5 h-3.5 w-3.5" />
            Auto-Layout
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="hidden lg:inline-flex"
          onClick={onToggleDesktopPanel}
          aria-label={panelOpen ? "Close studio panel" : "Open studio panel"}
        >
          {panelOpen ? (
            <PanelRightClose className="h-3.5 w-3.5" />
          ) : (
            <PanelRightOpen className="h-3.5 w-3.5" />
          )}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="lg:hidden"
          onClick={onOpenMobilePanel}
          aria-label="Open studio panel (mobile)"
        >
          <PanelRightOpen className="h-3.5 w-3.5" />
        </Button>
      </Panel>

      {hasManualTrigger && onRunWorkflow && (
        <Panel position="bottom-center">
          <Button type="button" size="sm" onClick={onRunWorkflow}>
            <Play className="mr-1.5 h-3.5 w-3.5" />
            Run Workflow
          </Button>
        </Panel>
      )}
    </>
  );
}

function WorkflowCanvasInner({
  workflowId,
  webhookSecret,
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  onAddNode,
  onUpdateNode,
  onDeleteNode,
  onAutoLayout,
  onRunWorkflow,
  onRegenerateWebhookSecret,
  requiresFileUpload,
  onRequiresFileUploadChange,
  nodeStates,
  mcpServers = [],
  knowledgebases = [],
  skills = [],
  agents = [],
  selectedNodeId: controlledSelectedNodeId,
  onSelectNode,
  readOnly = false,
  isNew = false,
  onBeforeBuilderChatSend,
  onCreateDraftForBuilderChat,
  onWorkflowMutated,
  panelMode: controlledPanelMode,
  onPanelModeChange,
}: WorkflowCanvasProps) {
  const [internalPanelMode, setInternalPanelMode] = useState<"build" | "chat">(
    "build",
  );
  const panelMode = controlledPanelMode ?? internalPanelMode;
  const setPanelMode = onPanelModeChange ?? setInternalPanelMode;
  const instance = useReactFlow();
  const {
    selectedNodeId: storeSelectedNodeId,
    setSelectedNodeId: setStoreSelectedNodeId,
    setEditorInstance,
  } = useWorkflowEditorStore();
  const selectedNodeId =
    controlledSelectedNodeId !== undefined
      ? controlledSelectedNodeId
      : storeSelectedNodeId;
  const setSelectedNodeId = onSelectNode ?? setStoreSelectedNodeId;
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [panelOpen, setPanelOpen] = useState(true);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);

  const openPanelForViewport = useCallback(() => {
    setPanelOpen(true);
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(max-width: 1023px)")?.matches
    ) {
      setMobilePanelOpen(true);
    }
  }, []);
  const measuredRef = useRef<Map<string, { width?: number; height?: number }>>(
    new Map(),
  );
  const onDeleteNodeRef = useRef(onDeleteNode);
  useEffect(() => {
    onDeleteNodeRef.current = onDeleteNode;
  }, [onDeleteNode]);

  useEffect(() => {
    setEditorInstance(instance);
    return () => setEditorInstance(null);
  }, [instance, setEditorInstance]);

  const agentById = useMemo(
    () => new Map(agents.map((a) => [a.id, a])),
    [agents],
  );

  const rfNodes = useMemo<Node<WorkflowCanvasNodeData>[]>(
    () =>
      toReactFlowNodes({
        nodes,
        measuredMap: measuredRef.current,
        agentById,
        selectedNodeId,
        nodeStates,
        requiresFileUpload,
        readOnly,
        onConfigure: (id) => {
          setSelectedNodeId(id);
          setPanelMode("build");
          openPanelForViewport();
        },
        onDelete: (id) => onDeleteNodeRef.current?.(id),
      }),
    [
      nodes,
      selectedNodeId,
      nodeStates,
      requiresFileUpload,
      readOnly,
      setSelectedNodeId,
      agentById,
      setPanelMode,
      openPanelForViewport,
    ],
  );

  const rfEdges = useMemo<Edge[]>(
    () => toReactFlowEdges({ edges, nodeStates, selectedEdgeIds }),
    [edges, nodeStates, selectedEdgeIds],
  );

  const {
    handleRfNodesChange,
    handleRfEdgesChange,
    handleConnect,
    handleAddNode,
    handleAddAgentNode,
  } = useWorkflowCanvasHandlers({
    readOnly,
    nodes,
    edges,
    rfNodes,
    rfEdges,
    measuredRef,
    instance,
    onNodesChange,
    onEdgesChange,
    onAddNode,
    setSelectedNodeId,
    setSelectedEdgeIds,
  });

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );
  const hasManualTrigger = nodes.some((n) => n.type === "manual_trigger");

  return (
    <div
      className={cn(
        "flex h-full min-h-0 w-full flex-1 overflow-hidden lg:min-h-[600px]",
        readOnly && "min-h-[600px]",
      )}
    >
      <div className="relative h-full min-w-0 flex-1">
        <ReactFlow
          nodes={rfNodes}
          edges={rfEdges}
          nodeTypes={WORKFLOW_NODE_TYPES}
          onNodesChange={handleRfNodesChange}
          onEdgesChange={handleRfEdgesChange}
          onConnect={handleConnect}
          onNodeClick={(_, rfNode) => {
            setSelectedNodeId(rfNode.id);
          }}
          onNodeDoubleClick={(_, rfNode) => {
            if (!readOnly) {
              setSelectedNodeId(rfNode.id);
              setPanelMode("build");
              openPanelForViewport();
            }
          }}
          onPaneClick={() => {
            setSelectedNodeId(null);
            setSelectedEdgeIds(new Set());
          }}
          nodesDraggable={!readOnly}
          nodesConnectable={!readOnly}
          elementsSelectable={true}
          fitView
          proOptions={{ hideAttribution: true }}
        >
          <Background />
          <Controls />
          <MiniMap
            zoomable
            pannable
            className={
              readOnly
                ? undefined
                : "max-md:hidden max-lg:[@media(max-height:30rem)]:hidden"
            }
          />

          <WorkflowCanvasOverlayPanels
            readOnly={readOnly}
            panelOpen={panelOpen}
            hasManualTrigger={hasManualTrigger}
            onAutoLayout={onAutoLayout}
            onToggleDesktopPanel={() => setPanelOpen((prev) => !prev)}
            onOpenMobilePanel={() => setMobilePanelOpen(true)}
            onRunWorkflow={onRunWorkflow}
          />
        </ReactFlow>
      </div>

      {!readOnly && onUpdateNode && onDeleteNode && (
        <WorkflowRightPanel
          workflowId={workflowId}
          selectedNode={selectedNode}
          allNodes={nodes}
          edges={edges}
          webhookSecret={webhookSecret}
          requiresFileUpload={requiresFileUpload}
          onRequiresFileUploadChange={onRequiresFileUploadChange}
          mcpServers={mcpServers}
          knowledgebases={knowledgebases}
          skills={skills}
          agents={agents}
          panelMode={panelMode}
          onPanelModeChange={setPanelMode}
          chatSlot={
            <WorkflowBuilderChat
              workflowId={workflowId}
              isNew={isNew}
              onCreateDraft={onCreateDraftForBuilderChat}
              onBeforeSend={onBeforeBuilderChatSend}
              onWorkflowMutated={onWorkflowMutated}
            />
          }
          open={panelOpen}
          mobileOpen={mobilePanelOpen}
          onMobileOpenChange={setMobilePanelOpen}
          onAddNode={handleAddNode}
          onAddAgentNode={handleAddAgentNode}
          onDeselectNode={() => setSelectedNodeId(null)}
          onUpdateNode={onUpdateNode}
          onDeleteNode={onDeleteNode}
          onRegenerateWebhookSecret={onRegenerateWebhookSecret}
        />
      )}
    </div>
  );
}

/**
 * Interactive React Flow DAG canvas wrapped in a dedicated provider.
 */
export function WorkflowCanvas(props: WorkflowCanvasProps) {
  return (
    <ReactFlowProvider>
      <WorkflowCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
