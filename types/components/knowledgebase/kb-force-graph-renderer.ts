import type { KbGraphEdge } from "@/types/knowledgebase/kb-graph-data";
import type {
  GraphCamera,
  PositionedGraphNode,
} from "@/types/lib/knowledgebase/force-graph-layout";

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
