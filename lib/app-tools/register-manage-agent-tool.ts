import { tool } from "ai";
import { z } from "zod";
import { ROUTES } from "@/config/routes";
import {
  createAgentForUser,
  updateAgentForUser,
} from "@/lib/agents/agent-service";
import { toToolFailure } from "@/lib/app-tools/format-service-error";
import { normaliseToolInput } from "@/lib/app-tools/normalise-tool-input";
import { agentGuardrailsSchema } from "@/schemas/agent/agent";
import { reasoningEffortSchema } from "@/schemas/providers/provider-registry";

const agentFieldsSchema = {
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  prompt: z.string().max(20_000).optional(),
  subagentPrompt: z.string().max(20_000).optional(),
  modelId: z.string().max(100).nullable().optional(),
  reasoningEffort: reasoningEffortSchema.nullable().optional(),
  knowledgebaseIds: z.array(z.string().uuid()).optional(),
  tools: z.array(z.string()).optional(),
  skillMode: z.enum(["dynamic", "none", "specific"]).optional(),
  skillIds: z.array(z.string()).optional(),
  promptMode: z.enum(["all", "none", "specific"]).optional(),
  promptIds: z.array(z.string()).optional(),
  subagentIds: z.array(z.string()).optional(),
  guardrails: agentGuardrailsSchema.optional(),
  avatar: z.string().url().max(1024).nullable().optional(),
};

const AGENT_JSON_FIELDS = [
  "knowledgebaseIds",
  "tools",
  "skillIds",
  "promptIds",
  "subagentIds",
  "guardrails",
] as const;

const AGENT_NULLABLE_KEYS = new Set(["modelId", "reasoningEffort", "avatar"]);

const manageAgentBaseSchema = z.object({
  action: z.enum(["create", "update"]),
  id: z
    .string()
    .uuid()
    .optional()
    .describe("UUID of the custom agent to update (required for 'update')."),
  ...agentFieldsSchema,
  name: agentFieldsSchema.name
    .optional()
    .describe("Agent name (required for 'create')."),
});

const manageAgentInputSchema = Object.assign(
  z.preprocess(
    (val) =>
      normaliseToolInput(val, {
        jsonFields: AGENT_JSON_FIELDS,
        preserveNullKeys: AGENT_NULLABLE_KEYS,
      }),
    manageAgentBaseSchema.superRefine((data, ctx) => {
      if (data.action === "create" && !data.name) {
        ctx.addIssue({
          code: "custom",
          path: ["name"],
          message: "Agent name is required when action is 'create'",
        });
      }
      if (data.action === "update" && !data.id) {
        ctx.addIssue({
          code: "custom",
          path: ["id"],
          message: "Agent id is required when action is 'update'",
        });
      }
    }),
  ),
  { shape: manageAgentBaseSchema.shape },
);

/**
 * Registers the deferred `manage_agent` tool for creating and updating custom agents.
 */
export function registerManageAgentTool(
  userId: string,
  options?: { deferLoading?: boolean },
) {
  return {
    manage_agent: tool({
      deferLoading: options?.deferLoading ?? true,
      description:
        "Creates or updates a custom Agent owned by the user with prompt, model, tools, knowledge bases, guardrails, and subagent links.",
      inputSchema: manageAgentInputSchema,
      execute: async (input) => {
        if (input.action === "create") {
          const { action: _, id: _id, ...data } = input;
          const res = await createAgentForUser(
            userId,
            data as Parameters<typeof createAgentForUser>[1],
          );
          if (!res.ok) return toToolFailure(res.error);
          return {
            success: true as const,
            action: "create" as const,
            id: res.value.id,
            name: res.value.name,
            route: ROUTES.AGENTS.detail(res.value.id),
          };
        }

        const { action: _, id, ...data } = input;
        const res = await updateAgentForUser(userId, id as string, data);
        if (!res.ok) return toToolFailure(res.error);
        return {
          success: true as const,
          action: "update" as const,
          id: res.value.id,
          name: res.value.name,
          route: ROUTES.AGENTS.detail(res.value.id),
        };
      },
    }),
  };
}
