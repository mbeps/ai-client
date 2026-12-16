"use client";

import { Maximize2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useTheme } from "next-themes";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getCanvasWorldPoint,
  renderForceGraphCanvas,
} from "@/components/knowledgebase/kb-force-graph-renderer";
import { Button } from "@/components/ui/button";
import {
  computeFitCamera,
  findNodeAtPoint,
  type GraphCamera,
  type PositionedGraphNode,
  worldToScreen,
} from "@/lib/knowledgebase/force-graph-layout";
import type { KbGraphEdge } from "@/types/knowledgebase/kb-graph-data";

/** Props for {@link KbForceGraph}. */
export interface KbForceGraphProps {
  nodes: PositionedGraphNode[];
  edges: KbGraphEdge[];
  adjacency: Map<string, Set<string>>;
  selectedDocId: string | null;
  onSelectDocId: (docId: string | null) => void;
  /** Incrementing `seq` re-centers even when focusing the same node ID repeatedly. */
  focusedNode?: { id: string; seq: number } | null;
  className?: string;
}

/**
 * Interactive HTML5 Canvas force-directed graph component inspired by Graphify.
 *
 * @param props - {@link KbForceGraphProps}
 * @returns Responsive canvas graph element with floating zoom/fit controls
 * @author Maruf Bepary
 */
export function KbForceGraph({
  nodes,
  edges,
  adjacency,
  selectedDocId,
  onSelectDocId,
  focusedNode,
  className = "",
}: KbForceGraphProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  // Shallow-clone caller nodes so dragging never mutates parent-owned props
  const localNodes = useMemo(() => nodes.map((n) => ({ ...n })), [nodes]);
  const nodeMap = useMemo(() => {
    const map = new Map<string, PositionedGraphNode>();
    for (const node of localNodes) map.set(node.id, node);
    return map;
  }, [localNodes]);

  const [camera, setCamera] = useState<GraphCamera>({ x: 0, y: 0, scale: 1 });
  const [containerSize, setContainerSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [hoveredNode, setHoveredNode] = useState<PositionedGraphNode | null>(
    null,
  );
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(
    null,
  );

  const isDraggingRef = useRef(false);
  const draggedNodeRef = useRef<PositionedGraphNode | null>(null);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const cameraStartRef = useRef<GraphCamera>({ x: 0, y: 0, scale: 1 });
  const hasMovedRef = useRef(false);

  const handleFit = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    setCamera(computeFitCamera(localNodes, rect.width, rect.height));
  }, [localNodes]);

  useEffect(() => {
    handleFit();
  }, [handleFit]);

  useEffect(() => {
    if (!focusedNode) return;
    const target = nodeMap.get(focusedNode.id);
    if (!target) return;
    setCamera({ x: target.x, y: target.y, scale: 1.3 });
  }, [focusedNode, nodeMap]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setContainerSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Native non-passive wheel listener so preventDefault() stops page scrolling
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const zoomFactor = e.deltaY < 0 ? 1.15 : 0.87;
      setCamera((prev) => ({
        ...prev,
        scale: Math.min(4, Math.max(0.1, prev.scale * zoomFactor)),
      }));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  const activeDocId = hoveredNode?.id ?? selectedDocId;
  const highlightSet = useMemo(() => {
    if (!activeDocId) return null;
    const set = new Set<string>([activeDocId]);
    for (const n of adjacency.get(activeDocId) ?? []) set.add(n);
    return set;
  }, [activeDocId, adjacency]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = containerSize?.width || rect.width;
    const height = containerSize?.height || rect.height;
    if (width === 0 || height === 0) return;

    canvas.width = width * dpr;
    canvas.height = height * dpr;

    renderForceGraphCanvas(ctx, {
      width,
      height,
      dpr,
      camera,
      nodes: localNodes,
      edges,
      nodeMap,
      isDark,
      selectedDocId,
      hoveredNodeId: hoveredNode?.id ?? null,
      activeDocId,
      highlightSet,
    });
  }, [
    camera,
    containerSize,
    localNodes,
    edges,
    nodeMap,
    isDark,
    selectedDocId,
    hoveredNode,
    highlightSet,
    activeDocId,
  ]);

  const clearHover = () => {
    setHoveredNode(null);
    setTooltipPos(null);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { worldPoint } = getCanvasWorldPoint(
      canvas,
      e.clientX,
      e.clientY,
      camera,
    );
    isDraggingRef.current = true;
    hasMovedRef.current = false;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    cameraStartRef.current = { ...camera };
    draggedNodeRef.current = findNodeAtPoint(
      localNodes,
      worldPoint.x,
      worldPoint.y,
    );
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { rect, worldPoint } = getCanvasWorldPoint(
      canvas,
      e.clientX,
      e.clientY,
      camera,
    );

    if (isDraggingRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      if (Math.hypot(dx, dy) > 3) hasMovedRef.current = true;

      if (draggedNodeRef.current) {
        draggedNodeRef.current.x = worldPoint.x;
        draggedNodeRef.current.y = worldPoint.y;
        setCamera((prev) => ({ ...prev }));
      } else {
        setCamera({
          scale: cameraStartRef.current.scale,
          x: cameraStartRef.current.x - dx / cameraStartRef.current.scale,
          y: cameraStartRef.current.y - dy / cameraStartRef.current.scale,
        });
      }
      return;
    }

    const hit = findNodeAtPoint(localNodes, worldPoint.x, worldPoint.y);
    if (hit) {
      setHoveredNode(hit);
      setTooltipPos(
        worldToScreen(hit.x, hit.y, camera, rect.width, rect.height),
      );
    } else {
      clearHover();
    }
  };

  const endPointerInteraction = (
    e: React.PointerEvent<HTMLCanvasElement>,
    selectOnClick: boolean,
  ) => {
    if (selectOnClick && !hasMovedRef.current && canvasRef.current) {
      const { worldPoint } = getCanvasWorldPoint(
        canvasRef.current,
        e.clientX,
        e.clientY,
        camera,
      );
      const hit = findNodeAtPoint(localNodes, worldPoint.x, worldPoint.y);
      onSelectDocId(hit ? hit.id : null);
    }
    isDraggingRef.current = false;
    draggedNodeRef.current = null;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Ignored if capture wasn't held
    }
  };

  const controls = [
    {
      label: "Zoom in",
      icon: ZoomIn,
      onClick: () =>
        setCamera((p) => ({ ...p, scale: Math.min(4, p.scale * 1.25) })),
    },
    {
      label: "Zoom out",
      icon: ZoomOut,
      onClick: () =>
        setCamera((p) => ({ ...p, scale: Math.max(0.1, p.scale * 0.8) })),
    },
    { label: "Fit graph to view", icon: Maximize2, onClick: handleFit },
    {
      label: "Reset zoom and position",
      icon: RotateCcw,
      onClick: () => setCamera({ x: 0, y: 0, scale: 1 }),
    },
  ];

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full overflow-hidden select-none ${className}`}
    >
      <canvas
        ref={canvasRef}
        data-testid="kb-force-graph-canvas"
        className="h-full w-full cursor-grab active:cursor-grabbing"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => endPointerInteraction(e, true)}
        onPointerCancel={(e) => {
          clearHover();
          endPointerInteraction(e, false);
        }}
        onPointerLeave={clearHover}
      />
      <div className="border-border/60 bg-background/90 absolute right-4 bottom-4 flex flex-col gap-1 rounded-md border p-1 shadow-md backdrop-blur">
        {controls.map(({ label, icon: Icon, onClick }) => (
          <Button
            key={label}
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            aria-label={label}
            onClick={onClick}
          >
            <Icon className="h-3.5 w-3.5" />
          </Button>
        ))}
      </div>
      {hoveredNode && tooltipPos && (
        <div
          data-testid="kb-graph-tooltip"
          className="border-border bg-popover/95 text-popover-foreground pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-md border px-2.5 py-1.5 text-xs shadow-lg backdrop-blur"
          style={{ left: `${tooltipPos.x}px`, top: `${tooltipPos.y - 12}px` }}
        >
          <div className="text-foreground font-semibold">
            {hoveredNode.name}
          </div>
          <div className="text-muted-foreground text-[11px]">
            {hoveredNode.documentType} • {hoveredNode.degree}{" "}
            {hoveredNode.degree === 1 ? "relation" : "relations"}
          </div>
        </div>
      )}
    </div>
  );
}
