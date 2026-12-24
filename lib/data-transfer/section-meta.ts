import type { DataTransferSectionMeta } from "@/types/lib/data-transfer/section-meta";
import type { DataTransferSection } from "@/types/schemas/data-transfer/data-transfer";

/** Human-readable labels and short descriptions for every export/import section. */
export const DATA_TRANSFER_SECTION_META: Record<
  DataTransferSection,
  DataTransferSectionMeta
> = {
  settings: {
    label: "Settings",
    description: "Global prompt, memory flag, approvals, and default models",
  },
  providers: {
    label: "Providers & Models",
    description: "OpenAI-compatible providers and models (secrets stripped)",
  },
  projects: {
    label: "Projects",
    description: "Project configs, prompts, and tool/skill/subagent modes",
  },
  agents: {
    label: "Custom Agents",
    description: "User-created agents and guardrails (built-ins excluded)",
  },
  prompts: {
    label: "Prompts",
    description: "Reusable slash-command prompt shortcuts and scopes",
  },
  skills: {
    label: "Skills",
    description: "SKILL.md instructions, bundled text files, and scopes",
  },
  memories: {
    label: "Memories",
    description: "Saved user and project-scoped memory entries",
  },
  mcpServers: {
    label: "MCP Connectors",
    description: "Server URLs and tool policies (headers & secrets stripped)",
  },
  uiTemplates: {
    label: "Interactive UI",
    description: "Reusable @json-render templates and default state",
  },
  workflows: {
    label: "Workflows",
    description: "DAG definitions, nodes, and edges (webhook secret stripped)",
  },
  chats: {
    label: "Chats",
    description: "Conversations and branching message trees (no attachments)",
  },
};
