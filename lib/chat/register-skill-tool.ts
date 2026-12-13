import { tool } from "ai";
import { and, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { MAX_SKILL_MODEL_OUTPUT_CHARS } from "@/config/skills";
import { db } from "@/drizzle/db";
import { skill } from "@/drizzle/schemas/skill-schema";
import { formatBundledFilesSection } from "@/lib/skills/format-active-skill";

/**
 * Scope context used to constrain dynamic skill loading to active entity or global skills.
 *
 * @author Maruf Bepary
 */
export interface SkillToolScopeContext {
  projectId?: string | null;
  assistantId?: string | null;
  agentId?: string | null;
}

/**
 * Registers the internal `load_skill` tool so the model can dynamically load full instructions
 * and bundled reference files for any skill in the available skills catalog.
 * Constrains lookups to permitted entity scope or global skills.
 *
 * @param userId - ID of the authenticated user
 * @param context - Optional entity scope context (projectId or assistantId)
 * @returns Tools dict containing `load_skill`
 * @author Maruf Bepary
 */
export function registerSkillTool(
  userId: string,
  context?: SkillToolScopeContext,
) {
  return {
    load_skill: tool({
      description:
        "Loads the complete instructions, procedural guidance, and bundled reference files for a specific agent skill from the available skills catalog. Call this tool whenever a task matches an available skill's description before generating your solution.",
      inputSchema: z.object({
        skillName: z
          .string()
          .min(1)
          .describe(
            "The exact name/slug of the skill to load (e.g. 'clean-code')",
          ),
      }),
      execute: async ({ skillName }) => {
        const cleanSlug = skillName.toLowerCase().trim();
        const conditions = [
          eq(skill.userId, userId),
          eq(skill.name, cleanSlug),
          eq(skill.enabled, true),
        ];

        const isGlobal = sql`cardinality(${skill.projectIds}) = 0 AND cardinality(${skill.agentIds}) = 0`;
        const matchScope = [];

        if (context?.projectId) {
          matchScope.push(sql`${context.projectId} = ANY(${skill.projectIds})`);
        }
        const scopedAgentId = context?.agentId ?? context?.assistantId;
        if (scopedAgentId) {
          matchScope.push(sql`${scopedAgentId} = ANY(${skill.agentIds})`);
        }

        if (matchScope.length > 0) {
          conditions.push(or(isGlobal, ...matchScope)!);
        } else {
          conditions.push(isGlobal);
        }

        const [found] = await db
          .select()
          .from(skill)
          .where(and(...conditions))
          .limit(1);

        if (!found) {
          return { error: `Skill "${skillName}" not found.` };
        }

        const filesText = formatBundledFilesSection(found.files);

        return {
          name: found.name,
          displayName: found.displayName,
          description: found.description,
          instructions: found.content + filesText,
        };
      },
      toModelOutput: ({ output }: { output: unknown }) => {
        const out = output as
          | { error: string }
          | {
              name: string;
              displayName: string;
              description: string;
              instructions: string;
            };
        if ("error" in out) {
          return { type: "text", value: out.error };
        }
        if (out.instructions.length <= MAX_SKILL_MODEL_OUTPUT_CHARS) {
          return { type: "json", value: out };
        }
        const notice =
          `\n\n[Truncated: skill bundle exceeded ${MAX_SKILL_MODEL_OUTPUT_CHARS.toLocaleString("en-US")} characters. ` +
          `Use inspect_workspace(action: "get", resource: "skills", identifier: "${out.name}", filePath: "<path>") to read specific bundled files.]`;
        const maxBody = Math.max(
          0,
          MAX_SKILL_MODEL_OUTPUT_CHARS - notice.length,
        );
        return {
          type: "json",
          value: {
            ...out,
            instructions: out.instructions.slice(0, maxBody) + notice,
          },
        };
      },
    }),
  };
}
