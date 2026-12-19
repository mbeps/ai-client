import { tool } from "ai";
import { z } from "zod";
import {
  CREATE_UPDATE_ACTIONS,
  PROMPT_MODES,
  SKILL_MODES,
} from "@/config/internal-tool-options";
import { ROUTES } from "@/config/routes";
import {
  createAgentForUser,
  updateAgentForUser,
} from "@/lib/agents/agent-service";
import { toToolFailure } from "@/lib/app-tools/format-service-error";
import { normaliseToolInput } from "@/lib/app-tools/normalise-tool-input";
import { agentGuardrailsUpdateSchema } from "@/schemas/agent/agent";
import { reasoningEffortSchema } from "@/schemas/providers/provider-registry";

const agentFieldsSchema = {
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  prompt: z.string().max(10_000).optional(),
  subagentPrompt: z.string().max(10_000).optional(),
  modelId: z.string().max(255).nullable().optional(),
  reasoningEffort: reasoningEffortSchema.nullable().optional(),
  knowledgebaseIds: z.array(z.uuid()).max(20).optional(),
  tools: z.array(z.string().max(255)).max(200).optional(),
  skillMode: z.enum(SKILL_MODES).optional(),
  skillIds: z.array(z.string().max(100)).max(100).optional(),
  promptMode: z.enum(PROMPT_MODES).optional(),
  promptIds: z.array(z.string().max(100)).max(100).optional(),
  subagentIds: z.array(z.string().max(100)).max(20).optional(),
  guardrails: agentGuardrailsUpdateSchema.optional(),
};

const AGENT_JSON_FIELDS = [
  "knowledgebaseIds",
  "tools",
  "skillIds",
  "promptIds",
  "subagentIds",
  "guardrails",
] as const;

const AGENT_NULLABLE_KEYS = new Set(["modelId", "reasoningEffort"]);

const manageAgentBaseSchema = z.object({
  action: z.enum(CREATE_UPDATE_ACTIONS),
  id: z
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
