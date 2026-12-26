import type { agent } from "@/drizzle/schemas/agent-schema";
import type { chat } from "@/drizzle/schemas/chat-schema";
import type { knowledgebase } from "@/drizzle/schemas/knowledgebase-schema";
import type { project } from "@/drizzle/schemas/project-schema";
import type { prompt } from "@/drizzle/schemas/prompt-schema";
import type { skill } from "@/drizzle/schemas/skill-schema";
import type { workflow } from "@/drizzle/schemas/workflow-schema";
import type { Action } from "@/types/sharing/action";
import type { GrantRole } from "@/types/sharing/grant-role";
import type { ResourceKind } from "@/types/sharing/resource-kind";
import type { Role } from "@/types/sharing/role";

/** Grantable roles, lowest to highest. `owner` is implicit and never stored. */
export const ROLES = ["viewer", "user", "editor"] as const;

/** Display labels for grantable sharing roles. */
export const GRANT_ROLE_LABELS: Record<GrantRole, string> = {
  viewer: "Viewer",
  user: "User",
  editor: "Editor",
};

/** Supported permission actions checked against {@link POLICY}. */
export const ACTIONS = ["read", "use", "update", "delete", "share"] as const;

/** Shareable entity kinds governed by the permission matrix. */
export const RESOURCE_KINDS = [
  "chat",
  "project",
  "agent",
  "knowledgebase",
  "workflow",
  "prompt",
  "skill",
] as const;

/** Numeric ordering for comparing role privilege levels. */
export const ROLE_RANK: Record<Role, number> = {
  viewer: 1,
  user: 2,
  editor: 3,
  owner: 4,
};

/** Maximum share mutations per user per minute (email lookup is an enumeration oracle). */
export const SHARE_RATE_LIMIT_PER_MINUTE = 20;

/** Default minimum role required for each permission action. */
const ACTION_MIN_ROLE: Record<Action, Role> = {
  read: "viewer",
  use: "user",
  update: "editor",
  delete: "owner",
  share: "owner",
};

/**
 * Minimum role per action, per kind. Data, not scattered `if` checks.
 * Every kind shares one matrix today; keyed per kind so a kind can diverge without touching callers.
 */
export const POLICY = Object.fromEntries(
  RESOURCE_KINDS.map((kind) => [kind, ACTION_MIN_ROLE]),
) as Record<ResourceKind, Record<Action, Role>>;

/** Drizzle insert row shapes keyed by shareable resource kind. */
interface InsertRow {
  chat: typeof chat.$inferInsert;
  project: typeof project.$inferInsert;
  agent: typeof agent.$inferInsert;
  knowledgebase: typeof knowledgebase.$inferInsert;
  workflow: typeof workflow.$inferInsert;
  prompt: typeof prompt.$inferInsert;
  skill: typeof skill.$inferInsert;
}

/**
 * Fields an editor may change. Reference fields (tools, KB/skill/prompt/subagent ids, modelId)
 * stay owner-only because an editor's pickers list the editor's own resources, not the owner's.
 * Typed against each table's insert keys so a renamed column breaks the build.
 */
export const EDITOR_FIELDS = {
  chat: ["title"],
  project: [
    "name",
    "description",
    "globalPrompt",
    "memoryEnabled",
    "autoSaveMemory",
  ],
  agent: [
    "name",
    "description",
    "prompt",
    "subagentPrompt",
    "reasoningEffort",
    "guardrails",
  ],
  knowledgebase: ["name", "description"],
  workflow: [
    "name",
    "description",
    "globalContext",
    "reasoningEffort",
    "requiresFileUpload",
  ],
  prompt: ["title", "shortcut", "content"],
  skill: ["displayName", "description", "content", "files"],
} as const satisfies {
  [K in ResourceKind]: readonly (keyof InsertRow[K])[];
};
