import type {
  KbGraphEdge,
  KbGraphNode,
} from "@/types/knowledgebase/kb-graph-data";

/**
 * Properties for the Knowledge Base graph node inspector component.
 *
 * @author Maruf Bepary
 */
export interface KbGraphNodeDetailsProps {
  /** Selected document node to inspect. */
  node: KbGraphNode;
  /** Complete list of knowledgebase documents to resolve linked document titles. */
  allDocuments: KbGraphNode[];
  /** Complete list of relationship edges in the knowledgebase. */
  relations: KbGraphEdge[];
  /** Callback to switch focus to a connected document node. */
  onSelectDocument: (docId: string) => void;
  /** Callback to dismiss the inspector view. */
  onClose: () => void;
}
