import { tool } from "ai";
import { PROMPTS } from "@/config/prompts";
import {
  findEnabledUiTemplate,
  touchUiTemplatesLastUsed,
} from "@/lib/chat/resolve-ui-template";
import {
  expandTemplateSpec,
  parseTemplateRef,
} from "@/lib/generative-ui/template-utils";
import { getLogger } from "@/lib/logger";
import { manageArtifactSchema } from "@/schemas/chat/chat";

const log = getLogger(["app", "chat", "tools"]);

/** Unwraps accidentally 3D-nested sheet data (`[[[...]]]`) into 2D rows (`[[...]]`). */
function normaliseSheetsData(sheets: unknown[]): unknown[] {
  return sheets.map((sheet) => {
    if (!sheet || typeof sheet !== "object") return sheet;
    const record = sheet as { data?: unknown };
    if (
      Array.isArray(record.data) &&
      record.data.length === 1 &&
      Array.isArray(record.data[0]) &&
      Array.isArray(record.data[0][0])
    ) {
      return { ...record, data: record.data[0] };
    }
    return sheet;
  });
}

/**
 * Resolves a `$template:` reference in artifact UI content against the user's
 * enabled UI templates.
 */
async function resolveArtifactUiTemplateContent(
  userId: string,
  content: string,
): Promise<{ ok: true; content: string } | { ok: false; message: string }> {
  const templateRef = parseTemplateRef(content);
  if (!templateRef) {
    return { ok: true, content };
  }

  const found = await findEnabledUiTemplate(userId, templateRef.slug);
  if (!found) {
    return {
      ok: false,
      message: `UI template "${templateRef.slug}" not found`,
    };
  }

  const expanded = expandTemplateSpec(
    found.spec,
    found.defaultState ?? {},
    templateRef.state,
  );
  if (!expanded.ok) {
    return { ok: false, message: expanded.error };
  }

  void touchUiTemplatesLastUsed(userId, [found.id]);
  return { ok: true, content: JSON.stringify(expanded.spec) };
}

/**
 * Registers the internal manage_artifact tool for interactive artifacts.
 *
 * @returns Object with manage_artifact tool definition
 * @author Maruf Bepary
 */
export function registerArtifactTool(userId?: string) {
  return {
    manage_artifact: tool({
      description: PROMPTS.TOOLS.MANAGE_ARTIFACT.DESCRIPTION,
      inputSchema: manageArtifactSchema,
      execute: async (args) => {
        try {
          // For spreadsheets the AI may pass `sheets` as a top-level arg instead of
          // embedding the JSON in `content`. Serialize it so the viewer can parse it.
          // ponytail: `text` is not in the advertised schema but some models still send it.
          let content = args.content || (args as { text?: string }).text || "";

          // If sheets are provided directly, use them to build the content
          if (args.sheets && Array.isArray(args.sheets)) {
            content = JSON.stringify({
              sheets: normaliseSheetsData(args.sheets),
            });
          } else if (args.sheets && typeof args.sheets === "string") {
            // Some models might stringify the sheets array themselves
            try {
              const parsedSheets = JSON.parse(args.sheets);
              if (Array.isArray(parsedSheets)) {
                content = JSON.stringify({
                  sheets: normaliseSheetsData(parsedSheets),
                });
              } else if (Array.isArray(parsedSheets?.sheets)) {
                content = JSON.stringify({
                  ...parsedSheets,
                  sheets: normaliseSheetsData(parsedSheets.sheets),
                });
              }
            } catch {
              // Fallback to raw string if it's not valid JSON
              content = args.sheets;
            }
          }

          if (args.type === "ui" && userId) {
            const resolved = await resolveArtifactUiTemplateContent(
              userId,
              content,
            );
            if (!resolved.ok) {
              return { success: false, message: resolved.message };
            }
            content = resolved.content;
          }

          const normalizedArgs = {
            id: crypto.randomUUID(),
            // Schema validates type at parse time, so args.type is always valid here.
            type: args.type,
            title: args.title || PROMPTS.TOOLS.MANAGE_ARTIFACT.DEFAULT_TITLE,
            content,
          };

          return {
            success: true,
            message: PROMPTS.TOOLS.MANAGE_ARTIFACT.SUCCESS_MESSAGE,
            artifact: normalizedArgs,
          };
        } catch (error) {
          log.error("Failed to process artifact tool call: {error}", {
            error: error instanceof Error ? error.message : String(error),
          });
          return {
            success: false,
            message:
              error instanceof Error ? error.message : "Unknown error occurred",
          };
        }
      },
      toModelOutput: ({ output }: { output: unknown }) => {
        const out = output as
          | {
              success?: boolean;
              message?: string;
              artifact?: { title?: string; type?: string };
            }
          | undefined;
        const title = out?.artifact?.title || "Artifact";
        const type = out?.artifact?.type || "document";
        const success = out?.success ?? true;
        return {
          type: "text",
          value: success
            ? `Artifact "${title}" (${type}) created successfully and presented to the user on canvas.`
            : `Failed to create artifact: ${out?.message || "Unknown error"}`,
        };
      },
    }),
  };
}
