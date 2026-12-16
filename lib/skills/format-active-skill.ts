import { fenceBlock } from "@/lib/skills/fence-block";
import type { Skill, SkillBundledFile } from "@/types/skill/skill";
import type { SkillRow } from "@/types/skill/skill-row";

/**
 * Formats a skill's bundled reference files as fenced Markdown subsections.
 *
 * @param files - Optional list of bundled files
 * @returns Formatted Markdown section, or `""` when empty
 */
export function formatBundledFilesSection(
  files: readonly SkillBundledFile[] | null | undefined,
): string {
  if (!files || files.length === 0) {
    return "";
  }
  return (
    "\n\n### Bundled Reference Files:\n" +
    files
      .map((f) => `#### File: ${f.path}\n${fenceBlock(f.content)}`)
      .join("\n\n")
  );
}

/**
 * Formats a pre-injected skill, including its bundled reference files.
 *
 * @param skill - The skill row to format
 * @returns The skill instructions as a system prompt section
 * @author Maruf Bepary
 */
export function formatActiveSkill(skill: Skill | SkillRow): string {
  const filesText = formatBundledFilesSection(skill.files);
  return `## Active Skill: ${skill.displayName} (${skill.name})\n${skill.content}${filesText}`;
}
