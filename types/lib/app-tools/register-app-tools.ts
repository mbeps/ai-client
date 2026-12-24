import type { ToolPermissionMode } from "@/types/tool/approval";

/** Options for registering app self-knowledge and deferred workspace tools. */
export interface RegisterAppToolsOptions {
  internalToolOverrides?: Record<string, ToolPermissionMode | undefined>;
  preUnlockedToolNames?: ReadonlySet<string>;
  includeManageSkill?: boolean;
}
