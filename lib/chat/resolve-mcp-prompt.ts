import { ok } from "@/lib/result/ok";

/**
 * Fetches an MCP prompt from a remote server and returns its text content.
 * Handles different content shapes (string, { type: "text", text }, { text }).
 *
 * @param serverId - The MCP server ID.
 * @param promptName - The prompt name to fetch.
 * @returns The concatenated prompt messages as a single string.
 * Transport rejection stays separate from a failed action result.
 * @author Maruf Bepary
 */
export async function resolveMcpPrompt(serverId: string, promptName: string) {
  const { getMcpPrompt } = await import("@/actions/mcp/get-mcp-prompt");
  const mcpPromptResult = await getMcpPrompt(serverId, promptName);
  if (!mcpPromptResult.ok) return mcpPromptResult;
  const promptData: unknown = mcpPromptResult.value;
  type McpPromptPayload = {
    messages?: Array<{
      content?: string | { type?: string; text?: string };
    }>;
  };
  const messages = (promptData as McpPromptPayload | null)?.messages;
  if (!messages) {
    return ok("");
  }
  const mcpContent = messages
    .map((m) => {
      if (typeof m.content === "string") return m.content;
      if (m.content?.type === "text") return m.content.text ?? "";
      if (m.content?.text) return m.content.text;
      return "";
    })
    .join("\n\n");

  return ok(mcpContent);
}
