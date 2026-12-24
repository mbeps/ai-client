import { tool } from "ai";
import { z } from "zod";
import { CREATE_UPDATE_ACTIONS } from "@/config/internal-tool-options";
import { ROUTES } from "@/config/routes";
import { toToolFailure } from "@/lib/app-tools/format-service-error";
import { normaliseToolInput } from "@/lib/app-tools/normalise-tool-input";
import {
  createPromptForUser,
  updatePromptForUser,
} from "@/lib/prompts/prompt-service";

const promptFieldsSchema = {
  title: z.string().min(1).max(100),
  shortcut: z
    .string()
    .min(1)
    .max(50)
    .regex(
      /^[a-zA-Z0-9._-]+$/,
      "Shortcuts can only contain letters, numbers, dots, underscores, and hyphens",
    ),
  content: z.string().min(1).max(10_000),
  projectIds: z.array(z.uuid()).max(100).optional(),
  agentIds: z.array(z.uuid()).max(100).optional(),
};

const PROMPT_JSON_FIELDS = ["projectIds", "agentIds"] as const;

const managePromptBaseSchema = z.object({
  action: z.enum(CREATE_UPDATE_ACTIONS),
  id: z
    .uuid()
    .optional()
    .describe("UUID of the prompt to update (required for 'update')."),
  title: promptFieldsSchema.title
    .optional()
    .describe("Prompt title (required for 'create')."),
  shortcut: promptFieldsSchema.shortcut
    .optional()
    .describe("Slash-command shortcut (required for 'create')."),
  content: promptFieldsSchema.content
    .optional()
    .describe("Prompt content (required for 'create')."),
  projectIds: promptFieldsSchema.projectIds,
  agentIds: promptFieldsSchema.agentIds,
});

const managePromptInputSchema = Object.assign(
  z.preprocess(
    (val) => normaliseToolInput(val, { jsonFields: PROMPT_JSON_FIELDS }),
    managePromptBaseSchema.superRefine((data, ctx) => {
      if (data.action === "create") {
        if (!data.title) {
          ctx.addIssue({
            code: "custom",
            path: ["title"],
            message: "Prompt title is required when action is 'create'",
          });
        }
        if (!data.shortcut) {
          ctx.addIssue({
            code: "custom",
            path: ["shortcut"],
            message: "Prompt shortcut is required when action is 'create'",
          });
        }
        if (!data.content) {
          ctx.addIssue({
            code: "custom",
            path: ["content"],
            message: "Prompt content is required when action is 'create'",
          });
        }
      }
      if (data.action === "update" && !data.id) {
        ctx.addIssue({
          code: "custom",
          path: ["id"],
          message: "Prompt id is required when action is 'update'",
        });
      }
    }),
  ),
  { shape: managePromptBaseSchema.shape },
);

/**
 * Registers the deferred `manage_prompt` tool for creating and updating prompt shortcuts.
 */
export function registerManagePromptTool(
  userId: string,
  options?: { deferLoading?: boolean },
) {
  return {
    manage_prompt: tool({
      deferLoading: options?.deferLoading ?? true,
      description:
        "Creates or updates a reusable slash-command Prompt shortcut owned by the user.",
      inputSchema: managePromptInputSchema,
      execute: async (input) => {
        if (input.action === "create") {
          const { action: _, id: _id, ...data } = input;
          const res = await createPromptForUser(
            userId,
            data as Parameters<typeof createPromptForUser>[1],
          );
          if (!res.ok) return toToolFailure(res.error);
          return {
            success: true as const,
            action: "create" as const,
            id: res.value.id,
            title: res.value.title,
            shortcut: res.value.shortcut,
            route: ROUTES.SETTINGS.PROMPTS.detail(res.value.id),
          };
        }

        const { action: _, id, ...data } = input;
        const res = await updatePromptForUser(userId, id as string, data);
        if (!res.ok) return toToolFailure(res.error);
        return {
          success: true as const,
          action: "update" as const,
          id: res.value.id,
          title: res.value.title,
          shortcut: res.value.shortcut,
          route: ROUTES.SETTINGS.PROMPTS.detail(res.value.id),
        };
      },
    }),
  };
}
