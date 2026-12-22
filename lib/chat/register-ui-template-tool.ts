import { type JSONValue, tool } from "ai";
import { z } from "zod";
import { MAX_UI_TEMPLATE_MODEL_OUTPUT_CHARS } from "@/config/ui-templates";
import {
  findEnabledUiTemplate,
  touchUiTemplatesLastUsed,
} from "@/lib/chat/resolve-ui-template";

/**
 * Registers the internal `load_ui_template` tool so the model can inspect a
 * saved template's full `@json-render` JSON spec and default state on demand.
 *
 * @param userId - ID of the authenticated user
 * @returns Tools dictionary containing `load_ui_template`
 */
export function registerUiTemplateTool(userId: string) {
  return {
    load_ui_template: tool({
      description:
        "Loads the full JSON spec and defaultState of a saved Interactive UI template from <available_ui_templates>. Use this only when you need to inspect its layout structure, valid Select options, or customize/fork it.",
      inputSchema: z.object({
        name: z
          .string()
          .min(1)
          .describe(
            "The exact slug of the saved UI template to load (e.g. 'email-draft')",
          ),
      }),
      execute: async ({ name }) => {
        const found = await findEnabledUiTemplate(userId, name);
        if (!found) {
          return { error: `UI template "${name}" not found.` };
        }

        // Opportunistically track recency without failing the read path.
        void touchUiTemplatesLastUsed(userId, [found.id]);

        return {
          name: found.name,
          description: found.description,
          defaultState: found.defaultState ?? {},
          spec: found.spec,
        };
      },
      toModelOutput: ({ output }: { output: unknown }) => {
        const out = output as
          | { error: string }
          | {
              name: string;
              description: string;
              defaultState: Record<string, JSONValue>;
              spec: string;
            };
        if ("error" in out) {
          return { type: "text", value: out.error };
        }
        if (out.spec.length <= MAX_UI_TEMPLATE_MODEL_OUTPUT_CHARS) {
          return { type: "json", value: out };
        }
        const notice = `\n[Truncated: template spec exceeded ${MAX_UI_TEMPLATE_MODEL_OUTPUT_CHARS.toLocaleString("en-US")} characters]`;
        const maxSpec = Math.max(
          0,
          MAX_UI_TEMPLATE_MODEL_OUTPUT_CHARS - notice.length,
        );
        return {
          type: "json",
          value: {
            ...out,
            spec: out.spec.slice(0, maxSpec) + notice,
          },
        };
      },
    }),
  };
}
