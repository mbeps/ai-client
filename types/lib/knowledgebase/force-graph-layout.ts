import type { KbGraphNode } from "@/types/knowledgebase/kb-graph-data";

/**
 * Node position and visualization metadata in the force-directed canvas layout.
 *
 * @author Maruf Bepary
 */
export interface PositionedGraphNode extends KbGraphNode {
  /** X coordinate in world space. */
  x: number;
  /** Y coordinate in world space. */
  y: number;
  /** Display radius in pixels, scaled by connection degree. */
  radius: number;
  /** Total number of inbound and outbound edges. */
  degree: number;
  /** Visual categorical color hex. */
  color: string;
}

/**
 * 2D camera viewport state for panning and zooming the canvas.
 *
 * @author Maruf Bepary
 */
export interface GraphCamera {
  /** World X offset at the viewport center. */
  x: number;
  /** World Y offset at the viewport center. */
  y: number;
  /** Zoom scale factor (1 = 100%). */
  scale: number;
}
