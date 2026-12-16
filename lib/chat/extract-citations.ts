import type { Citation } from "@/types/chat/citation";
import type { ToolResult } from "@/types/chat/tool-result";

/**
 * Extracts RAG citations from tool results by identifying search_knowledge_base outputs. Flattens citations from all matching tool results into a single array for message rendering. Used to display document sources and relevance scores to the user.
 *
 * @param toolResults - Array of tool execution results from message metadata
 * @returns Array of extracted citations; empty array if no search results found
 * @author Maruf Bepary
 */
export function extractCitations(toolResults: ToolResult[]): Citation[] {
  const citations: Citation[] = [];

  for (const tr of toolResults) {
    if (tr.toolName === "search_knowledge_base") {
      const raw = tr.result;
      let data: unknown = raw;
      if (typeof raw === "string") {
        try {
          data = JSON.parse(raw);
        } catch {
          data = null;
        }
      }
      if (
        data &&
        typeof data === "object" &&
        Array.isArray((data as { results?: unknown }).results)
      ) {
        citations.push(...(data as { results: Citation[] }).results);
      }
    }
  }

  return citations;
}
