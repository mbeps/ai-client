import { tool } from "ai";
import { z } from "zod";
import {
  CREATE_UPDATE_ACTIONS,
  SKILL_MODES,
} from "@/config/internal-tool-options";
import { ROUTES } from "@/config/routes";
import { toToolFailure } from "@/lib/app-tools/format-service-error";
import { normaliseToolInput } from "@/lib/app-tools/normalise-tool-input";
import {
  createWorkflowForUser,
  updateWorkflowForUser,
} from "@/lib/workflows/workflow-service";
import { reasoningEffortSchema } from "@/schemas/providers/provider-registry";
import {
  workflowApprovalConfigSchema,
  workflowCanvasConfigSchema,
  workflowEdgeSchema,
  workflowNodeSchema,
} from "@/schemas/workflows/workflow";

const workflowFieldsSchema = {
  name: z.string().min(1).max(120),
  description: z.string().max(1000).optional(),
  globalContext: z.string().max(4000).nullable().optional(),
  modelId: z.string().max(255).nullable().optional(),
  reasoningEffort: reasoningEffortSchema.nullable().optional(),
  tools: z.array(z.string()).optional(),
  skillMode: z.enum(SKILL_MODES).optional(),
  skillIds: z.array(z.string()).optional(),
  knowledgeBaseIds: z.array(z.string()).optional(),
  subagentIds: z.array(z.string()).optional(),
  requiresFileUpload: z.boolean().optional(),
  canvasConfig: workflowCanvasConfigSchema.optional(),
  approvalConfig: workflowApprovalConfigSchema.optional(),
  nodes: z.array(workflowNodeSchema).optional(),
  edges: z.array(workflowEdgeSchema).optional(),
};

const JSON_STRINGIFIED_FIELDS = [
  "nodes",
  "edges",
  "tools",
  "skillIds",
  "knowledgeBaseIds",
  "subagentIds",
  "canvasConfig",
  "approvalConfig",
] as const;

const TOP_LEVEL_NULLABLE_KEYS = new Set([
  "modelId",
  "reasoningEffort",
  "globalContext",
]);

const manageWorkflowBaseSchema = z.object({
  action: z.enum(CREATE_UPDATE_ACTIONS),
  id: z
    .uuid()
    .optional()
    .describe(
      "UUID of the workflow to update (required when action is 'update').",
    ),
  ...workflowFieldsSchema,
  name: workflowFieldsSchema.name
    .optional()
    .describe("Workflow name (required when action is 'create')."),
});

const manageWorkflowInputSchema = Object.assign(
  z.preprocess(
    (val) =>
      normaliseToolInput(val, {
        jsonFields: JSON_STRINGIFIED_FIELDS,
        preserveNullKeys: TOP_LEVEL_NULLABLE_KEYS,
      }),
    manageWorkflowBaseSchema.superRefine((data, ctx) => {
      if (data.action === "create" && !data.name) {
        ctx.addIssue({
          code: "custom",
          path: ["name"],
          message: "Workflow name is required when action is 'create'",
        });
      }
      if (data.action === "update" && !data.id) {
        ctx.addIssue({
          code: "custom",
          path: ["id"],
          message: "Workflow id is required when action is 'update'",
        });
      }
    }),
  ),
  { shape: manageWorkflowBaseSchema.shape },
);

/**
 * Registers the deferred `manage_workflow` tool for creating and updating DAG workflows.
 */
export function registerManageWorkflowTool(
  userId: string,
  options?: { deferLoading?: boolean; lockedWorkflowId?: string },
) {
  return {
    manage_workflow: tool({
      deferLoading: options?.deferLoading ?? true,
      description:
        "Creates or updates a visual DAG Workflow owned by the user, including validated nodes and directed edges.",
      inputSchema: manageWorkflowInputSchema,
      execute: async (input) => {
        if (options?.lockedWorkflowId) {
          if (
            input.action === "create" ||
            input.id !== options.lockedWorkflowId
          ) {
            return {
              success: false as const,
              error:
                "This assistant can only edit the currently open workflow.",
            };
          }
        }

        if (input.action === "create") {
          const { action: _, ...data } = input;
          const res = await createWorkflowForUser(
            userId,
            data as Parameters<typeof createWorkflowForUser>[1],
          );
          if (!res.ok) return toToolFailure(res.error);
          return {
            success: true as const,
            action: "create" as const,
            id: res.value.id,
            name: res.value.name,
            route: ROUTES.WORKFLOWS.AUTOMATIONS.detail(res.value.id),
          };
        }

        const { action: _, id, ...data } = input;
        const res = await updateWorkflowForUser(userId, id as string, data);
        if (!res.ok) return toToolFailure(res.error);
        return {
          success: true as const,
          action: "update" as const,
          id: res.value.id,
          name: res.value.name,
          route: ROUTES.WORKFLOWS.AUTOMATIONS.detail(res.value.id),
        };
      },
    }),
  };
}
