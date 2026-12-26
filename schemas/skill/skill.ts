import { z } from "zod";
import { dateField, idField, nameField } from "@/schemas/shared-fields";
import {
  hasSkillPathCollision,
  skillBundledFilePathSchema,
} from "@/schemas/skill/skill-file";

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

export const bundledFilesSchema = z
  .array(skillFileSchema)
  .refine((files) => !hasSkillPathCollision(files.map((file) => file.path)), {
    message:
      "Bundled file paths must be unique (case-insensitive) and cannot conflict with parent folders",
  });

const baseSkillFields = {
  name: skillSlugSchema,
  displayName: nameField,
  description: skillDescriptionSchema,
  content: z.string().min(1, "Instructions content (SKILL.md) is required"),
  files: bundledFilesSchema.default([]),
  enabled: z.boolean().default(true),
  projectIds: z.array(z.string()).default([]),
  agentIds: z.array(z.string()).default([]),
};

/**
 * Validates new Agent Skill creation.
 * Follows Open Agent Skills specification requirements.
 * projectIds and agentIds arrays scope the skill to specific projects and/or agents.
 *
 * @author Maruf Bepary
 */
export const createSkillSchema = z.object(baseSkillFields);

/**
 * Validation schema for the create skill form.
 * Keeps defaults compatible with 3-arg `useForm<Input, undefined, Output>`.
 *
 * @author Maruf Bepary
 */
export const createSkillFormSchema = z.object({
  name: createSkillSchema.shape.name,
  displayName: createSkillSchema.shape.displayName,
  description: createSkillSchema.shape.description,
  content: createSkillSchema.shape.content,
  enabled: z.boolean().default(true),
  projectIds: z.array(z.string()).default([]),
  agentIds: z.array(z.string()).default([]),
});

/**
 * Validates partial skill updates.
 * projectIds and agentIds arrays scope the skill to specific projects and/or agents.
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
  })
  .partial()
  .extend({
    files: bundledFilesSchema.optional(),
    enabled: z.boolean().optional(),
    projectIds: z.array(z.string()).optional(),
    agentIds: z.array(z.string()).optional(),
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
  agentIds: z.array(z.string()).default([]),
  createdAt: dateField,
  updatedAt: dateField,
});
