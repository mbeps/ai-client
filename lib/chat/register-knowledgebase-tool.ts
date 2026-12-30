import { type ToolSet, tool } from "ai";
import { env } from "@/config/env";
import { PROMPTS } from "@/config/prompts";
import { hybridSearch } from "@/lib/rag/hybrid-search";
import { runKbSubagent } from "@/lib/rag/run-kb-subagent";
import { searchKnowledgeBaseSchema } from "@/schemas/chat/chat";
import type { KnowledgebaseSubagentConfig } from "@/types/lib/chat/register-knowledgebase-tool";

const MAX_KB_TOOL_OUTPUT_CHARS = 8_000;
const TRUNCATION_NOTICE = "\n\n[Output truncated at 8,000 characters]";

/**
 * Truncates knowledge base tool output to `MAX_KB_TOOL_OUTPUT_CHARS` with a notice.
 */
function truncateToolOutput(text: string): string {
  if (text.length <= MAX_KB_TOOL_OUTPUT_CHARS) {
    return text;
  }
  const budget = MAX_KB_TOOL_OUTPUT_CHARS - TRUNCATION_NOTICE.length;
  return `${text.slice(0, budget)}${TRUNCATION_NOTICE}`;
}

/**
 * Registers the internal search_knowledge_base tool for semantic, keyword,
 * and graph-guided retrieval across active knowledge bases attached to the conversation.
 *
 * Internally runs an isolated Knowledge Base reader subagent (`runKbSubagent`) with access
 * to graph traversal, chunk search, and bounded document reading tools. This preserves
 * the main chat context window by keeping raw multi-page document chunks isolated while
 * returning a synthesized answer, discovered document relationships, and structured
 * citations compatible with the chat UI citation preview components.
 *
 * @param targetKbIds - List of knowledge base IDs attached to the chat
 * @param kbIsReady - Whether the knowledge bases have finished indexing
 * @param userId - ID of the authenticated user
 * @param subagentConfig - Optional model and context window config for isolated subagent execution
 * @returns Object with search_knowledge_base tool if eligible, empty object otherwise
 * @author Maruf Bepary
 */
export function registerKnowledgebaseTool(
  targetKbIds: string[],
  kbIsReady: boolean,
  userId: string,
  subagentConfig?: KnowledgebaseSubagentConfig,
): ToolSet {
  // search_knowledge_base is an automatic capability when KBs are attached and ready,
  // not a user-toggled tool in selectedTools (which only carries MCP/canvas/memory).
  const isGated = targetKbIds.length > 0 && kbIsReady;

  if (!isGated) {
    return {};
  }

  return {
    search_knowledge_base: tool({
      description: PROMPTS.TOOLS.SEARCH_KNOWLEDGE_BASE.DESCRIPTION,
      inputSchema: searchKnowledgeBaseSchema,
      execute: async (args, options) => {
        const { query } = args;
        const normalizedQuery = (query || "").trim();

        if (!normalizedQuery) {
          return {
            success: false,
            error:
              "Missing mandatory 'query' parameter. Search requires a specific keyword or phrase.",
          };
        }

        if (env.RAG_MODE === "vector") {
          const kbTarget =
            targetKbIds.length === 1 ? targetKbIds[0] : targetKbIds;
          const result = await hybridSearch(
            kbTarget,
            normalizedQuery,
            userId,
            env.RAG_TOP_K,
            undefined,
            options?.abortSignal,
            subagentConfig?.trustedConfigKbIds,
          );

          if (!result.ok) {
            return {
              success: false,
              error: result.error.message,
              code: result.error.code,
            };
          }
          const { hits, degraded } = result.value;
          if (hits.length === 0) {
            return {
              success: true,
              results: [],
              resultCount: 0,
              ...(degraded ? { degraded } : {}),
              message: `No results found for '${normalizedQuery}'. Try using different keywords or broader search terms.`,
            };
          }

          return {
            success: true,
            results: hits.map((r) => ({
              content: r.content,
              relevanceScore: r.score,
              documentId: r.documentId,
              documentName: r.documentName,
              ...(r.kbId ? { kbId: r.kbId } : {}),
              ...(r.kbName ? { kbName: r.kbName } : {}),
            })),
            resultCount: hits.length,
            ...(degraded ? { degraded } : {}),
          };
        }

        const subagentResult = await runKbSubagent({
          query: normalizedQuery,
          targetKbIds,
          userId,
          model: subagentConfig?.model,
          contextWindow: subagentConfig?.contextWindow,
          abortSignal: options?.abortSignal,
          trustedConfigKbIds: subagentConfig?.trustedConfigKbIds,
        });

        if (subagentResult.readerFailed) {
          if (subagentResult.results.length === 0) {
            return {
              success: false,
              error: "Knowledge Base Reader Failed",
            };
          }
          return {
            success: true,
            results: subagentResult.results,
            resultCount: subagentResult.results.length,
            degraded: true,
            message:
              "Knowledge Base reader synthesis failed; returning collected excerpts only.",
            ...(subagentResult.relatedDocuments &&
            subagentResult.relatedDocuments.length > 0
              ? { relatedDocuments: subagentResult.relatedDocuments }
              : {}),
          };
        }

        if (subagentResult.results.length === 0 && !subagentResult.answer) {
          return {
            success: true,
            results: [],
            resultCount: 0,
            message: `No results found for '${normalizedQuery}'. Try using different keywords or broader search terms.`,
          };
        }

        return {
          success: true,
          results: subagentResult.results,
          resultCount: subagentResult.results.length,
          ...(subagentResult.answer ? { answer: subagentResult.answer } : {}),
          ...(subagentResult.relatedDocuments &&
          subagentResult.relatedDocuments.length > 0
            ? { relatedDocuments: subagentResult.relatedDocuments }
            : {}),
        };
      },
      toModelOutput: ({
        output,
      }: {
        output: {
          success?: boolean;
          error?: string;
          message?: string;
          degraded?: boolean;
          answer?: string;
          results?: Array<{ documentName?: string; content?: string }>;
          relatedDocuments?: Array<{
            sourceDocName?: string;
            relationType?: string;
            targetDocName?: string;
          }>;
        };
      }) => {
        if (!output?.success) {
          return {
            type: "text",
            value: output?.error ?? "Failed to search knowledge base.",
          };
        }

        if (
          (!output?.results || output.results.length === 0) &&
          !output?.answer
        ) {
          return {
            type: "text",
            value:
              output?.message ??
              "No matching documents found in knowledge base.",
          };
        }

        if (output?.answer) {
          let text = `KNOWLEDGE BASE SYNTHESIS:\n${output.answer}\n`;

          if (output.relatedDocuments && output.relatedDocuments.length > 0) {
            text += `\nDOCUMENT RELATIONSHIPS:\n${output.relatedDocuments
              .map(
                (r) =>
                  `- "${r.sourceDocName}" ${r.relationType} "${r.targetDocName}"`,
              )
              .join("\n")}\n`;
          }

          if (output.results && output.results.length > 0) {
            const uniqueDocNames: string[] = [];
            const seenNames = new Set<string>();
            for (const r of output.results) {
              const name = r.documentName;
              if (name && !seenNames.has(name)) {
                seenNames.add(name);
                uniqueDocNames.push(name);
              }
            }
            if (uniqueDocNames.length > 0) {
              text += `\nSOURCES:\n${uniqueDocNames
                .map((name) => `- "${name}"`)
                .join("\n")}`;
            }
          }

          return {
            type: "text",
            value: truncateToolOutput(text.trim()),
          };
        }

        const rawText = (
          output.results as Array<{
            documentName?: string;
            content?: string;
          }>
        )
          .map(
            (r, i: number) =>
              `[Source ${i + 1}: ${r.documentName}]\n${r.content}`,
          )
          .join("\n\n");

        const prefix =
          output.degraded && output.message ? `${output.message}\n\n` : "";

        return {
          type: "text",
          value: truncateToolOutput(`${prefix}${rawText}`),
        };
      },
    }),
  };
}
