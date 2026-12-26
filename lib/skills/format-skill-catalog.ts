import type { SkillSummary } from "@/types/skill/skill";

/**
 * Escapes angle brackets in text embedded inside XML catalog tags.
 *
 * @param value - Raw text value
 * @returns XML-safe text string
 */
function escapeXmlText(value: string): string {
  return value.replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Formats the skills catalog that advertises dynamically loadable skills.
 *
 * @param availableSkills - Skills reachable through the `load_skill` tool
 * @returns The catalog as a system prompt section
 * @author Maruf Bepary
 */
export function formatSkillCatalog(availableSkills: SkillSummary[]): string {
  const catalogXml = availableSkills
    .map(
      (s) =>
        `  <skill>\n    <name>${s.name}</name>\n    <description>${escapeXmlText(s.description)}</description>\n  </skill>`,
    )
    .join("\n");

  return `## Available Agent Skills
You have access to specialized agent skills for domain workflows.
If a task matches an available skill's description, call the \`load_skill\` tool with the skill's name to retrieve its full procedural instructions before responding.

<available_skills>
${catalogXml}
</available_skills>`;
}
