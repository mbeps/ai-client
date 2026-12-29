import { toast } from "sonner";
import { PROMPTS } from "@/config/prompts";
import { resolveMcpPrompt } from "@/lib/chat/resolve-mcp-prompt";
import { getLogger } from "@/lib/logger";
import { useAppStore } from "@/lib/store/use-app-store";
import type { BuildMetadataOptions } from "@/types/hooks/chat/stream/use-stream-types";

const log = getLogger(["app", "chat", "stream"]);

/**
 * Builds the metadata object for the user message, tracking model, tools, and prompt info.
 *
 * @param options - Message metadata options including models, assistants, and tools
 * @returns Metadata record for the turn message
 * @author Maruf Bepary
 */
export function buildMetadata(
  options: BuildMetadataOptions,
): Record<string, unknown> {
  const metadataObj: Record<string, unknown> = {
    model: options.model,
    selectedServerIds: options.selectedServerIds,
    selectedTools: options.selectedTools,
  };

  const stringEntries: [string, string | undefined][] = [
    ["agentId", options.selectedAssistantId],
    ["subagentModelId", options.subagentModelId],
  ];
  for (const [key, val] of stringEntries) {
    if (val) metadataObj[key] = val;
  }

  const listEntries: [string, string[] | undefined][] = [
    ["selectedKbIds", options.selectedKbIds],
    ["selectedSkillIds", options.selectedSkillIds],
  ];
  for (const [key, list] of listEntries) {
    if (list && list.length > 0) metadataObj[key] = list;
  }

  if (options.subagentsEnabled !== undefined) {
    metadataObj.subagentsEnabled = options.subagentsEnabled;
  }
  if (options.subagentIds !== undefined) {
    metadataObj.subagentIds = options.subagentIds;
  }
  if (options.reasoningEffort !== undefined) {
    metadataObj.reasoningEffort = options.reasoningEffort;
  }
  if (options.approvalMode !== undefined) {
    metadataObj.approvalMode = options.approvalMode;
  }
  if (options.attachments && options.attachments.length > 0) {
    metadataObj.hasAttachments = true;
  }
  return metadataObj;
}

/**
 * Resolves a single prompt chunk from MCP server or local store.
 *
 * @param promptId - Prompt ID (either UUID or 'mcp:<server>:<prompt>' format)
 * @param prompts - Local store prompts
 * @returns Resolved prompt content string or undefined
 * @author Maruf Bepary
 */
async function resolveSinglePromptChunk(
  promptId: string,
  prompts: Array<{ id: string; content?: string }>,
): Promise<string | undefined> {
  if (promptId.startsWith("mcp:")) {
    const parts = promptId.split(":");
    const serverId = parts[1];
    const promptName = parts.slice(2).join(":");
    if (!serverId || !promptName) return undefined;
    try {
      const result = await resolveMcpPrompt(serverId, promptName);
      if (result.ok) return result.value;
      toast.error("Failed to load MCP prompt. Sending message without it.", {
        description: result.error.message,
      });
      return undefined;
    } catch (err) {
      log.error("Failed to load MCP prompt", { error: err });
      toast.error("Failed to load MCP prompt. Sending message without it.");
      return undefined;
    }
  }
  const local = prompts.find((p) => p.id === promptId);
  return local?.content || undefined;
}

/**
 * Resolves the final message content by handling MCP prompts and slash-command prompts.
 *
 * @param content - User's typed message content
 * @param selectedPromptIds - Array of active prompt IDs to prepend/inject
 * @param metadataObj - Mutable metadata object where prompt names are recorded
 * @returns Object with fullContent string
 * @author Maruf Bepary
 */
export async function resolveContent(
  content: string,
  selectedPromptIds: string[] = [],
  metadataObj: Record<string, unknown> = {},
): Promise<{ fullContent: string }> {
  const meta = metadataObj;
  if (selectedPromptIds.length === 0) return { fullContent: content };

  const promptChunks: string[] = [];
  const resolvedPromptIds: string[] = [];
  const prompts = useAppStore.getState().prompts;

  const resolvedChunks = await Promise.all(
    selectedPromptIds.map((promptId) =>
      resolveSinglePromptChunk(promptId, prompts),
    ),
  );

  for (let i = 0; i < selectedPromptIds.length; i++) {
    const chunk = resolvedChunks[i];
    if (chunk) {
      promptChunks.push(chunk);
      resolvedPromptIds.push(selectedPromptIds[i]);
    }
  }

  meta.promptIds = resolvedPromptIds;
  if (resolvedPromptIds[0]) meta.promptId = resolvedPromptIds[0];

  if (promptChunks.length === 0) {
    return { fullContent: content };
  }

  meta.userContent = content;

  return {
    fullContent:
      promptChunks.join(PROMPTS.COMPOSITION.SLASH_PROMPT_SEPARATOR) +
      PROMPTS.COMPOSITION.SLASH_PROMPT_SEPARATOR +
      content,
  };
}
