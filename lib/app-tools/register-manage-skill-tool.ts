import { tool } from "ai";
import { z } from "zod";
import { SKILL_ACTIONS } from "@/config/internal-tool-options";
import { ROUTES } from "@/config/routes";
import { normaliseToolInput } from "@/lib/app-tools/normalise-tool-input";
import { deleteSkillFileForUser } from "@/lib/skills/delete-skill-file";
import {
  createSkillForUser,
  updateSkillForUser,
} from "@/lib/skills/skill-crud-service";
import { writeSkillFileForUser } from "@/lib/skills/write-skill-file";
import { skillSlugSchema } from "@/schemas/skill/skill";

/**
 * Strips surrounding quotes/brackets and whitespace from a tool input string.
 */
function normalise(value: string): string {
  return value.replace(/^["'[\]]+|["'[\]]+$/g, "").trim();
}

/**
 * Normalises and validates a skill slug against `skillSlugSchema`.
 */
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
  action: z.enum(SKILL_ACTIONS),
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
 * Parsed input shape accepted by the `manage_skill` internal tool.
 */
interface ManageSkillInput {
  action: "create" | "update" | "write_file" | "delete_file";
  name?: string;
  skillName?: string;
  displayName?: string;
  description?: string;
  content?: string;
  enabled?: boolean;
  path?: string;
}

/**
 * Builds the common skill identifier and settings-route metadata for tool results.
 */
function buildSkillResultMeta(row: { id: string; name: string }) {
  return {
    id: row.id,
    skillId: row.id,
    name: row.name,
    skillName: row.name,
    route: ROUTES.SETTINGS.SKILLS.detail(row.id),
  };
}

/**
 * Formats an unknown error into a failed tool response payload.
 */
function formatToolError(err: unknown) {
  return {
    success: false as const,
    error: err instanceof Error ? err.message : String(err),
  };
}

/**
 * Handles the `create` action of the `manage_skill` tool.
 */
async function handleCreateSkill(userId: string, input: ManageSkillInput) {
  if (!input.content || input.content.trim().length === 0) {
    return {
      success: false as const,
      error: "SKILL.md content cannot be empty.",
    };
  }
  const slug = resolveSlug(input.name ?? "");
  if ("error" in slug) return { success: false as const, error: slug.error };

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
      ...buildSkillResultMeta(row),
      displayName: row.displayName,
    };
  } catch (err: unknown) {
    return formatToolError(err);
  }
}

/**
 * Handles the `update` action of the `manage_skill` tool.
 */
async function handleUpdateSkill(
  userId: string,
  slugName: string,
  input: ManageSkillInput,
) {
  if (input.content !== undefined && input.content.trim().length === 0) {
    return {
      success: false as const,
      error: "SKILL.md content cannot be empty.",
    };
  }
  try {
    const row = await updateSkillForUser(userId, slugName, {
      ...(input.displayName !== undefined
        ? { displayName: input.displayName }
        : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    });
    if (!row) {
      return {
        success: false as const,
        error: `Skill "${slugName}" not found.`,
      };
    }
    return {
      success: true as const,
      action: "update" as const,
      ...buildSkillResultMeta(row),
    };
  } catch (err: unknown) {
    return formatToolError(err);
  }
}

/**
 * Handles the `write_file` action of the `manage_skill` tool.
 */
async function handleWriteSkillFile(
  userId: string,
  slugName: string,
  input: ManageSkillInput,
) {
  try {
    const result = await writeSkillFileForUser(
      userId,
      slugName,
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
      ...buildSkillResultMeta(result.skill),
      path: result.path,
      target: result.target,
    };
  } catch (err: unknown) {
    return formatToolError(err);
  }
}

/**
 * Handles the `delete_file` action of the `manage_skill` tool.
 */
async function handleDeleteSkillFile(
  userId: string,
  slugName: string,
  input: ManageSkillInput,
) {
  try {
    const result = await deleteSkillFileForUser(
      userId,
      slugName,
      normalise(input.path ?? ""),
    );
    if ("error" in result) {
      return { success: false as const, error: result.error };
    }
    return {
      success: true as const,
      action: "delete_file" as const,
      ...buildSkillResultMeta(result.skill),
      path: result.path,
    };
  } catch (err: unknown) {
    return formatToolError(err);
  }
}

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
          return handleCreateSkill(userId, input);
        }
        const slug = resolveSlug(input.skillName ?? "");
        if ("error" in slug) {
          return { success: false as const, error: slug.error };
        }
        if (input.action === "update") {
          return handleUpdateSkill(userId, slug.name, input);
        }
        if (input.action === "write_file") {
          return handleWriteSkillFile(userId, slug.name, input);
        }
        return handleDeleteSkillFile(userId, slug.name, input);
      },
    }),
  };
}
