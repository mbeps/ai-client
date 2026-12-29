import { env } from "@/config/env";
import { AppException } from "@/lib/error/app-exception";
import { getLogger } from "@/lib/logger";
import { exploreKbGraph } from "@/lib/rag/explore-kb-graph";
import { hybridSearch } from "@/lib/rag/hybrid-search";

const log = getLogger(["app", "workflows", "context"]);

/**
 * Retrieves formatted knowledge base context for a workflow's ready KB IDs.
 */
export async function fetchWorkflowKbContext(params: {
  userId: string;
  actorId?: string;
  workflowRow: {
    id: string;
    name: string;
    description?: string | null;
    globalContext?: string | null;
  };
  readyKbIds: string[];
  throwOnError?: boolean;
}): Promise<string> {
  const { userId, actorId, workflowRow, readyKbIds, throwOnError } = params;
  if (readyKbIds.length === 0) return "";
  try {
    if (env.RAG_MODE === "file_read") {
      const graph = await exploreKbGraph({ kbIds: readyKbIds, userId });
      if (graph.documents.length > 0) {
        const lines = graph.documents.map(
          (d) => `- "${d.name}" (${d.documentType}): ${d.summary}`,
        );
        return `\n\nKnowledge Base Document Catalog:\n${lines.join("\n")}`;
      }
      return "";
    }

    const query =
      workflowRow.globalContext || workflowRow.description || workflowRow.name;
    const result = await hybridSearch(
      readyKbIds,
      query,
      actorId ?? userId,
      env.TRANSFORM_TOP_K,
      undefined,
      undefined,
      readyKbIds,
    );
    if (!result.ok) throw new AppException(result.error);
    const allChunks = result.value.hits;
    if (allChunks.length > 0) {
      return (
        "\n\nKnowledge Base Context:\n" +
        allChunks.map((c) => c.content).join("\n---\n")
      );
    }
  } catch (err) {
    log.warn("KB retrieval failed for workflow {workflowId}: {error}", {
      workflowId: workflowRow.id,
      error: err instanceof Error ? err.message : String(err),
    });
    if (throwOnError) {
      throw err;
    }
  }
  return "";
}
