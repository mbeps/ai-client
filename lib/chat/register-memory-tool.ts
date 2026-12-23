import { type ToolSet, tool } from "ai";
import { PROMPTS } from "@/config/prompts";
import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { saveMemoryForUser } from "@/lib/memory/save-memory-for-user";
import { saveMemoryToolSchema } from "@/schemas/memory/memory";

/**
 * Registers the internal save_memory tool for persisting user or project facts.
 * Inside a project chat (`projectId` provided), saves default to `"project"` scope
 * unless the model explicitly passes `scope: "global"`. Outside a project, `scope`
 * is ignored and saves always go to global scope.
 *
 * @param userId - ID of the authenticated user
 * @param selectedTools - Optional list of tool IDs selected for this chat
 * @param projectId - Optional owning project ID of the current chat
 * @returns Object with save_memory tool if eligible, empty object otherwise
 * @author Maruf Bepary
 */
export function registerMemoryTool(
  userId: string,
  selectedTools?: string[],
  projectId?: string | null,
): ToolSet {
  const isGated =
    selectedTools === undefined ||
    selectedTools.includes(INTERNAL_TOOL_IDS.MANAGE_MEMORY) ||
    selectedTools.includes("save_memory");

  if (!isGated) {
    return {};
  }

  const normalizedProjectId = projectId ?? null;

  return {
    save_memory: tool({
      description: PROMPTS.TOOLS.SAVE_MEMORY.DESCRIPTION,
      inputSchema: saveMemoryToolSchema,
      execute: async (args) => {
        const content = (args.content || "").trim();
        if (!content) {
          return {
            success: false,
            error: "Memory content cannot be empty.",
          };
        }

        const targetProjectId =
          normalizedProjectId && args.scope !== "global"
            ? normalizedProjectId
            : null;

        try {
          const res = await saveMemoryForUser(userId, content, targetProjectId);
          if (!res.ok) {
            return {
              success: false,
              error: res.error.message,
            };
          }
          const memory = res.value;
          const label = targetProjectId ? "Project memory" : "Global memory";
          return {
            success: true,
            message: `${label} saved: "${memory.content}".`,
            memoryId: memory.id,
          };
        } catch (error) {
          return {
            success: false,
            error:
              error instanceof Error ? error.message : "Failed to save memory.",
          };
        }
      },
    }),
  };
}
