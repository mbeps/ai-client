import { tool } from "ai";
import { z } from "zod";
import { ROUTES } from "@/config/routes";
import { normaliseToolInput } from "@/lib/app-tools/normalise-tool-input";
import { deleteSkillFileForUser } from "@/lib/skills/delete-skill-file";
import {
  createSkillForUser,
  updateSkillForUser,
} from "@/lib/skills/skill-crud-service";
import { writeSkillFileForUser } from "@/lib/skills/write-skill-file";
import { skillSlugSchema } from "@/schemas/skill/skill";

function normalise(value: string): string {
  return value.replace(/^["'[\]]+|["'[\]]+$/g, "").trim();
}

function resolveSlug(value: string): { name: string } | { error: string } {
  const candidate = normalise(value).toLowerCase();
  const parsed = skillSlugSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      error: parsed.error.issues.map((issue) => issue.message).join(" "),
    };
  }
  return { name: parsed.data };
}

const skillNameSchema = z
  .string()
  .min(1)
  .describe(
    "Exact slug of the skill, lowercase with hyphens (e.g. 'clean-code').",
  );

const manageSkillBaseSchema = z.object({
  action: z.enum(["create", "update", "write_file", "delete_file"]),
  name: z
    .string()
    .max(64)
    .optional()
    .describe(
      "Skill slug for 'create', lowercase letters, numbers and hyphens.",
    ),
  skillName: skillNameSchema
    .optional()
    .describe(
      "Existing skill slug (required for 'update', 'write_file', 'delete_file').",
    ),
  displayName: z.string().min(1).max(100).optional(),
  description: z.string().min(1).max(500).optional(),
  content: z
    .string()
    .max(100_000)
    .optional()
    .describe("SKILL.md or file body content."),
  enabled: z.boolean().optional(),
  path: z
    .string()
    .optional()
    .describe(
      "Relative path inside the skill (required for 'write_file' and 'delete_file').",
    ),
});

const manageSkillInputSchema = Object.assign(
  z.preprocess(
    (val) => normaliseToolInput(val),
    manageSkillBaseSchema.superRefine((data, ctx) => {
      if (data.action === "create") {
        if (!data.name) {
          ctx.addIssue({
            code: "custom",
            path: ["name"],
            message: "name is required for 'create'",
          });
        }
        if (!data.displayName) {
          ctx.addIssue({
            code: "custom",
            path: ["displayName"],
            message: "displayName is required for 'create'",
          });
        }
        if (!data.description) {
          ctx.addIssue({
            code: "custom",
            path: ["description"],
            message: "description is required for 'create'",
          });
        }
        if (!data.content || data.content.length < 1) {
          ctx.addIssue({
            code: "custom",
            path: ["content"],
            message: "content is required for 'create'",
          });
        }
        return;
      }
      if (!data.skillName) {
        ctx.addIssue({
          code: "custom",
          path: ["skillName"],
          message: "skillName is required",
        });
      }
      if (
        (data.action === "write_file" || data.action === "delete_file") &&
        !data.path
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["path"],
          message: "path is required",
        });
      }
      if (data.action === "write_file" && data.content === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["content"],
          message: "content is required for 'write_file'",
        });
      }
    }),
  ),
  { shape: manageSkillBaseSchema.shape },
);

/**
 * Registers the consolidated `manage_skill` tool (`create`, `update`,
 * `write_file`, `delete_file`).
 *
 * @param userId - Authenticated owner user ID
 * @param options - Optional deferral override (defaults to `deferLoading: true`)
 * @returns Tool map containing `manage_skill`
 */
export function registerManageSkillTool(
  userId: string,
  options?: { deferLoading?: boolean },
) {
  return {
    manage_skill: tool({
      deferLoading: options?.deferLoading ?? true,
      description:
        "Creates or updates a user-owned Agent Skill, or writes/deletes bundled files inside it.",
      inputSchema: manageSkillInputSchema,
      execute: async (input) => {
        if (input.action === "create") {
          if (!input.content || input.content.trim().length === 0) {
            return {
              success: false as const,
              error: "SKILL.md content cannot be empty.",
            };
          }
          const slug = resolveSlug(input.name ?? "");
          if ("error" in slug)
            return { success: false as const, error: slug.error };

          try {
            const row = await createSkillForUser(userId, {
              name: slug.name,
              displayName: input.displayName as string,
              description: input.description as string,
              content: input.content,
              files: [],
              enabled: true,
            });
            return {
              success: true as const,
              action: "create" as const,
              id: row.id,
              skillId: row.id,
              name: row.name,
              skillName: row.name,
              displayName: row.displayName,
              route: ROUTES.SKILLS.detail(row.id),
            };
          } catch (err: unknown) {
            return {
              success: false as const,
              error: err instanceof Error ? err.message : String(err),
            };
          }
        }

        const slug = resolveSlug(input.skillName ?? "");
        if ("error" in slug)
          return { success: false as const, error: slug.error };

        if (input.action === "update") {
          try {
            const row = await updateSkillForUser(userId, slug.name, {
              ...(input.displayName !== undefined
                ? { displayName: input.displayName }
                : {}),
              ...(input.description !== undefined
                ? { description: input.description }
                : {}),
              ...(input.enabled !== undefined
                ? { enabled: input.enabled }
                : {}),
            });
            if (!row) {
              return {
                success: false as const,
                error: `Skill "${slug.name}" not found.`,
              };
            }
            return {
              success: true as const,
              action: "update" as const,
              id: row.id,
              skillId: row.id,
              name: row.name,
              skillName: row.name,
              route: ROUTES.SKILLS.detail(row.id),
            };
          } catch (err: unknown) {
            return {
              success: false as const,
              error: err instanceof Error ? err.message : String(err),
            };
          }
        }

        if (input.action === "write_file") {
          try {
            const result = await writeSkillFileForUser(
              userId,
              slug.name,
              normalise(input.path ?? ""),
              input.content ?? "",
            );
            if ("error" in result) {
              return { success: false as const, error: result.error };
            }
            return {
              success: true as const,
              action: "write_file" as const,
              fileAction: result.action,
              id: result.skill.id,
              skillId: result.skill.id,
              name: result.skill.name,
              skillName: result.skill.name,
              path: result.path,
              target: result.target,
              route: ROUTES.SKILLS.detail(result.skill.id),
            };
          } catch (err: unknown) {
            return {
              success: false as const,
              error: err instanceof Error ? err.message : String(err),
            };
          }
        }

        try {
          const result = await deleteSkillFileForUser(
            userId,
            slug.name,
            normalise(input.path ?? ""),
          );
          if ("error" in result) {
            return { success: false as const, error: result.error };
          }
          return {
            success: true as const,
            action: "delete_file" as const,
            id: result.skill.id,
            skillId: result.skill.id,
            name: result.skill.name,
            skillName: result.skill.name,
            path: result.path,
            route: ROUTES.SKILLS.detail(result.skill.id),
          };
        } catch (err: unknown) {
          return {
            success: false as const,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      },
    }),
  };
}
