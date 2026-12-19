import { tool } from "ai";
import { z } from "zod";
import {
  CREATE_UPDATE_ACTIONS,
  PROMPT_MODES,
  SKILL_MODES,
} from "@/config/internal-tool-options";
import { ROUTES } from "@/config/routes";
import { toToolFailure } from "@/lib/app-tools/format-service-error";
import { normaliseToolInput } from "@/lib/app-tools/normalise-tool-input";
import {
  createProjectForUser,
  updateProjectForUser,
} from "@/lib/projects/project-service";

const projectFieldsSchema = {
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  globalPrompt: z.string().max(10_000).optional(),
  tools: z.array(z.string()).optional(),
  skillMode: z.enum(SKILL_MODES).optional(),
  skillIds: z.array(z.string()).optional(),
  promptMode: z.enum(PROMPT_MODES).optional(),
  promptIds: z.array(z.string()).optional(),
  subagentIds: z.array(z.string()).optional(),
  knowledgebaseId: z.uuid().nullable().optional(),
};

const PROJECT_JSON_FIELDS = [
  "tools",
  "skillIds",
  "promptIds",
  "subagentIds",
] as const;

const PROJECT_NULLABLE_KEYS = new Set(["knowledgebaseId"]);

const manageProjectBaseSchema = z.object({
  action: z.enum(CREATE_UPDATE_ACTIONS),
  id: z
    .uuid()
    .optional()
    .describe("UUID of the project to update (required for 'update')."),
  ...projectFieldsSchema,
  name: projectFieldsSchema.name
    .optional()
    .describe("Project name (required for 'create')."),
});

const manageProjectInputSchema = Object.assign(
  z.preprocess(
    (val) =>
      normaliseToolInput(val, {
        jsonFields: PROJECT_JSON_FIELDS,
        preserveNullKeys: PROJECT_NULLABLE_KEYS,
      }),
    manageProjectBaseSchema.superRefine((data, ctx) => {
      if (data.action === "create" && !data.name) {
        ctx.addIssue({
          code: "custom",
          path: ["name"],
          message: "Project name is required when action is 'create'",
        });
      }
      if (data.action === "update" && !data.id) {
        ctx.addIssue({
          code: "custom",
          path: ["id"],
          message: "Project id is required when action is 'update'",
        });
      }
    }),
  ),
  { shape: manageProjectBaseSchema.shape },
);

/**
 * Registers the deferred `manage_project` tool for creating and updating projects.
 */
export function registerManageProjectTool(
  userId: string,
  options?: { deferLoading?: boolean },
) {
  return {
    manage_project: tool({
      deferLoading: options?.deferLoading ?? true,
      description:
        "Creates or updates a Project owned by the user, including system prompt, tools, skills, knowledge base, and subagents.",
      inputSchema: manageProjectInputSchema,
      execute: async (input) => {
        if (input.action === "create") {
          const { action: _, id: _id, ...data } = input;
          const res = await createProjectForUser(
            userId,
            data as Parameters<typeof createProjectForUser>[1],
          );
          if (!res.ok) return toToolFailure(res.error);
          return {
            success: true as const,
            action: "create" as const,
            id: res.value.id,
            name: res.value.name,
            route: ROUTES.PROJECTS.detail(res.value.id),
          };
        }

        const { action: _, id, ...data } = input;
        const res = await updateProjectForUser(userId, id as string, data);
        if (!res.ok) return toToolFailure(res.error);
        return {
          success: true as const,
          action: "update" as const,
          id: res.value.id,
          name: res.value.name,
          route: ROUTES.PROJECTS.detail(res.value.id),
        };
      },
    }),
  };
}
