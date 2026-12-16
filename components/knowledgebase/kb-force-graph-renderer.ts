import {
  type GraphCamera,
  type PositionedGraphNode,
  screenToWorld,
} from "@/lib/knowledgebase/force-graph-layout";
import type { KbGraphEdge } from "@/types/knowledgebase/kb-graph-data";

/**
 * Converts client pointer coordinates to world-space coordinates using the canvas bounding rect.
 *
 * @param canvas - Target canvas element
 * @param clientX - Pointer client X coordinate
 * @param clientY - Pointer client Y coordinate
 * @param camera - Active graph camera
 * @returns Canvas bounding rect and world-space point
 * @author Maruf Bepary
 */
export function getCanvasWorldPoint(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  camera: GraphCamera,
): { rect: DOMRect; worldPoint: { x: number; y: number } } {
  const rect = canvas.getBoundingClientRect();
  return {
    rect,
    worldPoint: screenToWorld(
      clientX - rect.left,
      clientY - rect.top,
      camera,
      rect.width,
      rect.height,
    ),
  };
}

/**
 * Parameters required to render the force-directed knowledgebase graph on a 2D canvas.
 *
 * @author Maruf Bepary
 */
export interface RenderForceGraphParams {
  width: number;
  height: number;
  dpr: number;
  camera: GraphCamera;
  nodes: PositionedGraphNode[];
  edges: KbGraphEdge[];
  nodeMap: Map<string, PositionedGraphNode>;
  isDark: boolean;
  selectedDocId: string | null;
  hoveredNodeId: string | null;
  activeDocId: string | null;
  highlightSet: Set<string> | null;
}

function drawEdges(
  ctx: CanvasRenderingContext2D,
  params: RenderForceGraphParams,
): void {
  const { edges, nodeMap, highlightSet, activeDocId, isDark, camera } = params;

  for (const edge of edges) {
    const u = nodeMap.get(edge.sourceDocId);
    const v = nodeMap.get(edge.targetDocId);
    if (!u || !v) continue;

    const isConnectedToActive =
      highlightSet &&
      (highlightSet.has(u.id) || highlightSet.has(v.id)) &&
      (u.id === activeDocId || v.id === activeDocId);

    ctx.beginPath();
    ctx.moveTo(u.x, u.y);
    ctx.lineTo(v.x, v.y);

    if (highlightSet) {
      if (isConnectedToActive) {
        ctx.strokeStyle = isDark ? "#38bdf8" : "#0284c7";
        ctx.lineWidth = 1.8 / camera.scale;
        ctx.globalAlpha = 0.9;
      } else {
        ctx.strokeStyle = isDark ? "#27272a" : "#e4e4e7";
        ctx.lineWidth = 0.6 / camera.scale;
        ctx.globalAlpha = 0.15;
      }
    } else {
      ctx.strokeStyle = isDark ? "#3f3f46" : "#cbd5e1";
      ctx.lineWidth = 0.8 / camera.scale;
      ctx.globalAlpha = 0.55;
    }

    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawNodes(
  ctx: CanvasRenderingContext2D,
  params: RenderForceGraphParams,
): void {
  const { nodes, selectedDocId, hoveredNodeId, highlightSet, isDark, camera } =
    params;

  for (const node of nodes) {
    const isSelected = node.id === selectedDocId;
    const isHovered = hoveredNodeId === node.id;
    const isHighlighted = !highlightSet || highlightSet.has(node.id);

    ctx.save();
    ctx.beginPath();
    ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
    ctx.fillStyle = node.color;
    ctx.globalAlpha = isHighlighted ? 1 : 0.18;
    ctx.fill();

    if (isSelected || isHovered) {
      ctx.strokeStyle = isDark ? "#ffffff" : "#09090b";
      ctx.lineWidth = 2.5 / camera.scale;
      ctx.globalAlpha = 1;
      ctx.stroke();
    } else {
      ctx.strokeStyle = isDark ? "#18181b" : "#ffffff";
      ctx.lineWidth = 1 / camera.scale;
      ctx.stroke();
    }

    ctx.restore();
  }
}

function drawHubLabels(
  ctx: CanvasRenderingContext2D,
  params: RenderForceGraphParams,
): void {
  const { nodes, selectedDocId, hoveredNodeId, highlightSet, isDark, camera } =
    params;

  ctx.font = `600 ${Math.max(9, Math.min(13, 11 / camera.scale))}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  for (const node of nodes) {
    const isSelected = node.id === selectedDocId;
    const isHovered = hoveredNodeId === node.id;
    if (!isSelected && !isHovered && node.degree < 3) continue;

    const isDimmed = highlightSet && !highlightSet.has(node.id);
    ctx.fillStyle = isDimmed
      ? isDark
        ? "#52525b"
        : "#a1a1aa"
      : isDark
        ? "#f4f4f5"
        : "#18181b";
    ctx.globalAlpha = isDimmed ? 0.3 : 1;

    const displayName =
      node.name.length > 20 ? `${node.name.slice(0, 18)}…` : node.name;
    ctx.fillText(displayName, node.x, node.y + node.radius + 3);
  }
}

/**
 * Renders the knowledgebase force-directed graph (background, edges, nodes, and hub labels)
 * onto a 2D canvas context.
 *
 * @param ctx - Canvas 2D rendering context
 * @param params - {@link RenderForceGraphParams}
 * @author Maruf Bepary
 */
export function renderForceGraphCanvas(
  ctx: CanvasRenderingContext2D,
  params: RenderForceGraphParams,
): void {
  const { width, height, dpr, camera, isDark } = params;

  ctx.resetTransform?.();
  ctx.scale(dpr, dpr);

  ctx.fillStyle = isDark ? "#09090b" : "#fafafa";
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(camera.scale, camera.scale);
  ctx.translate(-camera.x, -camera.y);

  drawEdges(ctx, params);
  drawNodes(ctx, params);
  drawHubLabels(ctx, params);

  ctx.restore();
}
