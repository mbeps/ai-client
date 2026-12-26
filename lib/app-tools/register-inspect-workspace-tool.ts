import { type JSONValue, tool } from "ai";
import { z } from "zod";
import {
  INSPECT_ACTIONS,
  INSPECTABLE_RESOURCES,
} from "@/config/internal-tool-options";
import { MAX_SKILL_MODEL_OUTPUT_CHARS } from "@/config/skills";
import { listWorkspaceResourceItems } from "@/lib/app-tools/inspect-workspace-list";
import { getWorkspaceResource } from "@/lib/app-tools/inspect-workspace-queries";
import { normaliseToolInput } from "@/lib/app-tools/normalise-tool-input";

const MAX_INSPECT_MODEL_OUTPUT_CHARS = 8_000;

const resourceSchema = z.enum(INSPECTABLE_RESOURCES);

const inspectWorkspaceBaseSchema = z.object({
  action: z.enum(INSPECT_ACTIONS),
  resource: resourceSchema.describe(
    "Workspace resource type to list or inspect.",
  ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe("Maximum items to return (default 50, max 100, for 'list')."),
  identifier: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Resource UUID (or slug for skills, or builtin:* ID for built-in agents; required for 'get').",
    ),
  filePath: z
    .string()
    .optional()
    .describe("For skills only: relative file path inside the skill to read."),
});

const inspectWorkspaceInputSchema = Object.assign(
  z.preprocess(
    (val) => normaliseToolInput(val),
    inspectWorkspaceBaseSchema.superRefine((data, ctx) => {
      if (data.action === "get" && !data.identifier) {
        ctx.addIssue({
          code: "custom",
          path: ["identifier"],
          message: "identifier is required when action is 'get'",
        });
      }
    }),
  ),
  { shape: inspectWorkspaceBaseSchema.shape },
);

/**
 * Registers the deferred `inspect_workspace` read-only lookup tool.
 *
 * @param userId - Authenticated owner user ID
 * @param options - Optional deferral override (defaults to `deferLoading: true`)
 * @returns Tool map containing `inspect_workspace`
 */
export function registerInspectWorkspaceTool(
  userId: string,
  options?: { deferLoading?: boolean },
) {
  return {
    inspect_workspace: tool({
      deferLoading: options?.deferLoading ?? true,
      description:
        "Lists or inspects the user's workspace resources (skills, projects, agents, prompts, workflows, memories, models, knowledgebases, connectors) without exposing secrets.",
      inputSchema: inspectWorkspaceInputSchema,
      execute: async (input) => {
        try {
          if (input.action === "list") {
            const items = await listWorkspaceResourceItems(
              userId,
              input.resource,
              input.limit,
            );
            return {
              success: true as const,
              action: "list" as const,
              resource: input.resource,
              items,
              count: items.length,
            };
          }

          const item = await getWorkspaceResource(
            userId,
            input.resource,
            input.identifier as string,
            input.filePath,
          );
          if (!item) {
            return {
              success: false as const,
              error: `${input.resource} "${input.identifier}" not found.`,
            };
          }
          return {
            success: true as const,
            action: "get" as const,
            resource: input.resource,
            item,
          };
        } catch {
          return {
            success: false as const,
            error: "Failed to inspect workspace resource.",
          };
        }
      },
      toModelOutput: ({ output }: { output: unknown }) => {
        const serialized = JSON.stringify(output);
        const outputObj =
          typeof output === "object" && output !== null
            ? (output as { resource?: string; item?: { name?: string } })
            : null;
        const isSkill = outputObj?.resource === "skills";
        const cap = isSkill
          ? MAX_SKILL_MODEL_OUTPUT_CHARS
          : MAX_INSPECT_MODEL_OUTPUT_CHARS;

        if (serialized.length <= cap) {
          return { type: "json", value: output as JSONValue };
        }

        const skillName = outputObj?.item?.name ?? "<skill-name>";
        const notice = isSkill
          ? `\n\n[Truncated: skill bundle exceeded ${cap.toLocaleString("en-US")} characters. Use inspect_workspace(action: "get", resource: "skills", identifier: "${skillName}", filePath: "<path>") to read specific bundled files.]`
          : `\n\n[Truncated: inspect_workspace output exceeded ${cap.toLocaleString("en-US")} characters. Narrow your query with a smaller limit or inspect a specific item.]`;
        const maxBody = Math.max(0, cap - notice.length);
        return {
          type: "text",
          value: serialized.slice(0, maxBody) + notice,
        };
      },
    }),
  };
}
