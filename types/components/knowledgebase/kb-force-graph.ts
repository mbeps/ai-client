import type { KbGraphEdge } from "@/types/knowledgebase/kb-graph-data";
import type { PositionedGraphNode } from "@/types/lib/knowledgebase/force-graph-layout";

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
