import { z } from "zod";
import {
  BUILT_IN_AGENT_IDS,
  LINKABLE_BUILT_IN_AGENT_IDS,
} from "@/config/built-in-agents";
import { promptIdsSchema, promptModeSchema } from "@/schemas/prompt/prompt";
import { reasoningEffortSchema } from "@/schemas/providers/provider-registry";
import {
  contentField,
  descriptionField,
  idField,
  modelIdField,
  nameField,
  renameSchema,
} from "@/schemas/shared-fields";
import { skillIdsSchema, skillModeSchema } from "@/schemas/skill/skill-config";

/**
 * Accepts either a custom agent UUID or any built-in system agent ID.
 */
export const agentIdOrBuiltInField = z.union([
  idField,
  z.enum(BUILT_IN_AGENT_IDS),
]);

/**
 * Accepts either a custom agent UUID or a linkable built-in subagent ID (excludes `builtin:kb-reader`).
 */
export const subagentTargetIdField = z.union([
  idField,
  z.enum(LINKABLE_BUILT_IN_AGENT_IDS),
]);

const agentGuardrailsBaseShape = {
  maxSteps: z.number().int().min(1).max(30),
  scratchpadAccess: z.enum(["read_write", "read_only", "none"]),
  isolateTools: z.boolean(),
};

/**
 * Validates execution guardrails for a delegated Layer-2 subagent run.
 */
export const agentGuardrailsSchema = z.object({
  maxSteps: agentGuardrailsBaseShape.maxSteps.default(10),
  scratchpadAccess:
    agentGuardrailsBaseShape.scratchpadAccess.default("read_write"),
  isolateTools: agentGuardrailsBaseShape.isolateTools.default(true),
});

/**
 * Validates partial updates to subagent execution guardrails without re-applying defaults.
 */
export const agentGuardrailsUpdateSchema = z
  .object(agentGuardrailsBaseShape)
  .partial();

/**
 * Validates creation of a new unified Agent.
 */
export const createAgentSchema = z.object({
  name: nameField,
  description: descriptionField,
  prompt: contentField.optional(),
  subagentPrompt: contentField.optional(),
  modelId: modelIdField.nullable().optional(),
  reasoningEffort: reasoningEffortSchema.nullable().optional(),
  knowledgebaseIds: z.array(idField).max(20).optional(),
  tools: z.array(z.string().max(255)).max(200).optional(),
  skillMode: skillModeSchema.optional(),
  skillIds: skillIdsSchema.optional(),
  promptMode: promptModeSchema.optional(),
  promptIds: promptIdsSchema.optional(),
  subagentIds: z.array(subagentTargetIdField).max(20).optional(),
  guardrails: agentGuardrailsSchema.optional(),
});

/**
 * Validates partial updates to an existing custom Agent without re-applying inner `.default()` values.
 */
export const updateAgentSchema = createAgentSchema
  .omit({
    skillMode: true,
    skillIds: true,
    promptMode: true,
    promptIds: true,
    guardrails: true,
  })
  .partial()
  .extend({
    skillMode: z.enum(["dynamic", "none", "specific"]).optional(),
    skillIds: z.array(z.string().max(100)).max(100).optional(),
    promptMode: z.enum(["all", "none", "specific"]).optional(),
    promptIds: z.array(z.string().max(100)).max(100).optional(),
    guardrails: agentGuardrailsUpdateSchema.optional(),
  });

/**
 * Validates renaming an Agent.
 */
export const renameAgentSchema = renameSchema;
