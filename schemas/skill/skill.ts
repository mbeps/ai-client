import { z } from "zod";
import { dateField, idField, nameField } from "@/schemas/shared-fields";
import { skillBundledFilePathSchema } from "@/schemas/skill/skill-file";

/**
 * Maximum character length allowed for skill descriptions across schemas and database records.
 *
 * @author Maruf Bepary
 */
export const SKILL_DESCRIPTION_MAX_LENGTH = 500;

/**
 * Validates a skill slug/identifier conforming to lowercase alphanumeric and hyphen format.
 *
 * @author Maruf Bepary
 */
export const skillSlugSchema = z
  .string()
  .min(1, "Skill name/slug is required")
  .max(64, "Skill name must be at most 64 characters")
  .regex(
    /^[a-z0-9-]+$/,
    "Skill name must contain only lowercase alphanumeric characters and hyphens",
  );

const skillDescriptionSchema = z
  .string()
  .min(1, "Description is required")
  .max(
    SKILL_DESCRIPTION_MAX_LENGTH,
    `Description must be at most ${SKILL_DESCRIPTION_MAX_LENGTH} characters`,
  );

/**
 * Validates an individual bundled file within an agent skill directory structure.
 *
 * @author Maruf Bepary
 */
export const skillFileSchema = z.object({
  path: skillBundledFilePathSchema,
  content: z.string(),
});

const bundledFilesSchema = z.array(skillFileSchema).refine(
  (files) => {
    const seen = new Set<string>();
    for (const file of files) {
      const lower = file.path.toLowerCase();
      if (seen.has(lower)) return false;
      seen.add(lower);
    }
    return true;
  },
  {
    message: "Duplicate bundled file paths (case-insensitive) are not allowed",
  },
);

const baseSkillFields = {
  name: skillSlugSchema,
  displayName: nameField,
  description: skillDescriptionSchema,
  content: z.string().min(1, "Instructions content (SKILL.md) is required"),
  files: bundledFilesSchema.default([]),
  enabled: z.boolean().default(true),
  projectIds: z.array(z.string()).default([]),
  agentIds: z.array(z.string()).optional(),
  assistantIds: z.array(z.string()).default([]),
};

/**
 * Validates new Agent Skill creation.
 * Follows Open Agent Skills specification requirements.
 * projectIds and assistantIds arrays scope the skill to specific projects and/or assistants.
 *
 * @author Maruf Bepary
 */
export const createSkillSchema = z.object(baseSkillFields);

/**
 * Validates partial skill updates.
 * projectIds and assistantIds arrays scope the skill to specific projects and/or assistants.
 *
 * @author Maruf Bepary
 */
export const updateSkillSchema = z
  .object(baseSkillFields)
  .omit({
    files: true,
    enabled: true,
    projectIds: true,
    agentIds: true,
    assistantIds: true,
  })
  .partial()
  .extend({
    files: bundledFilesSchema.optional(),
    enabled: z.boolean().optional(),
    projectIds: z.array(z.string()).optional(),
    agentIds: z.array(z.string()).optional(),
    assistantIds: z.array(z.string()).optional(),
  });

/**
 * Full Agent Skill schema as stored and serialized in the application.
 *
 * @author Maruf Bepary
 */
export const skillSchema = z.object({
  id: idField,
  userId: z.string(),
  name: skillSlugSchema,
  displayName: nameField,
  description: z.string().min(1).max(SKILL_DESCRIPTION_MAX_LENGTH),
  content: z.string().min(1),
  files: z.array(skillFileSchema).default([]),
  enabled: z.boolean().default(true),
  projectIds: z.array(z.string()).default([]),
  agentIds: z.array(z.string()).optional(),
  assistantIds: z.array(z.string()).default([]),
  createdAt: dateField,
  updatedAt: dateField,
});

/**
 * Input payload shape for creating a new custom agent skill.
 *
 * @author Maruf Bepary
 */
export type CreateSkillInput = z.infer<typeof createSkillSchema>;

/**
 * Input payload shape for updating an existing agent skill.
 *
 * @author Maruf Bepary
 */
export type UpdateSkillInput = z.infer<typeof updateSkillSchema>;
