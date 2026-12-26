import { ROUTES } from "@/config/routes";
import type {
  StorageChatAttRow,
  StorageChatRow,
  StorageCountRow,
  StorageKbDocAggRow,
  StorageNamedEntityRow,
  StorageWorkflowAttRow,
  StorageWorkflowRunRow,
} from "@/types/lib/storage/build-storage-entities";
import type {
  StorageEntityItem,
  StorageSort,
} from "@/types/settings/storage-stats";

/** Aggregated chat count, file count, and byte totals for a project or agent. */
interface EntityTotals {
  chatCount: number;
  fileCount: number;
  bytes: number;
}

/** Aggregated file count and byte totals. */
interface FileTotals {
  fileCount: number;
  bytes: number;
}

/**
 * Coerces an unknown numeric value to a finite non-negative number.
 *
 * @param value - Raw value from database aggregation
 * @returns Non-negative finite number, defaulting to `0`
 */
function toNonNegativeNumber(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Appends `s` to a singular noun unless `count` is exactly `1`.
 *
 * @param count - Item count
 * @param singular - Singular noun form
 * @returns Singular or plural label
 */
function pluralize(count: number, singular: string): string {
  return count === 1 ? singular : `${singular}s`;
}

/**
 * Accumulates a chat's file and byte totals into a target entity rollup map.
 *
 * @param map - Destination rollup map keyed by entity ID
 * @param id - Target entity ID, or `null` to skip
 * @param att - Attachment count and byte totals for one chat
 */
function addEntityTotals(
  map: Map<string, EntityTotals>,
  id: string | null,
  att: FileTotals,
) {
  if (!id) return;
  const prev = map.get(id) ?? { chatCount: 0, fileCount: 0, bytes: 0 };
  prev.chatCount += 1;
  prev.fileCount += att.fileCount;
  prev.bytes += att.bytes;
  map.set(id, prev);
}

/**
 * Rolls up chat attachment counts and byte totals by `projectId` and `agentId`.
 */
export function rollupChatTotals(
  chatRows: StorageChatRow[],
  chatAttMap: Map<string, FileTotals>,
): {
  projectTotals: Map<string, EntityTotals>;
  agentTotals: Map<string, EntityTotals>;
} {
  const projectTotals = new Map<string, EntityTotals>();
  const agentTotals = new Map<string, EntityTotals>();

  for (const row of chatRows) {
    const att = chatAttMap.get(row.id) ?? { fileCount: 0, bytes: 0 };
    addEntityTotals(projectTotals, row.projectId, att);
    addEntityTotals(agentTotals, row.agentId, att);
  }

  return { projectTotals, agentTotals };
}

/**
 * Indexes chat attachment aggregation rows by `chatId`.
 *
 * @param rows - Aggregated attachment rows per chat
 * @returns Map from chat ID to file count and byte totals
 */
export function buildChatAttMap(
  rows: StorageChatAttRow[],
): Map<string, FileTotals> {
  return new Map(
    rows.map((r) => [
      r.chatId,
      {
        fileCount: toNonNegativeNumber(r.fileCount),
        bytes: toNonNegativeNumber(r.bytes),
      },
    ]),
  );
}

/**
 * Maps chat database rows, message counts, and attachment totals into storage entity items.
 *
 * @param chatRows - Chat metadata rows
 * @param chatMessageRows - Message count rows per chat
 * @param chatAttMap - Pre-indexed attachment totals per chat
 * @returns Storage breakdown items for chats
 */
export function buildChatEntities(
  chatRows: StorageChatRow[],
  chatMessageRows: StorageCountRow[],
  chatAttMap: Map<string, FileTotals>,
): StorageEntityItem[] {
  const chatMsgMap = new Map(
    chatMessageRows.map((r) => [r.chatId, toNonNegativeNumber(r.count)]),
  );

  return chatRows.map((c) => {
    const att = chatAttMap.get(c.id) ?? { fileCount: 0, bytes: 0 };
    const messageCount = chatMsgMap.get(c.id) ?? 0;
    return {
      id: c.id,
      type: "chat",
      name: c.title || "Untitled Chat",
      bytes: att.bytes,
      fileCount: att.fileCount,
      secondaryCount: messageCount,
      secondaryLabel: `${messageCount} ${pluralize(messageCount, "message")}`,
      updatedAt: c.updatedAt.toISOString(),
      deletesFiles: true,
      href: ROUTES.CHATS.detail(c.id),
      subtitle: c.projectName ?? undefined,
    };
  });
}

/**
 * Maps project rows and rolled-up chat totals into storage entity items.
 *
 * @param projectRows - Project metadata rows
 * @param projectTotals - Rolled-up chat/file/byte totals per project
 * @returns Storage breakdown items for projects
 */
export function buildProjectEntities(
  projectRows: StorageNamedEntityRow[],
  projectTotals: Map<string, EntityTotals>,
): StorageEntityItem[] {
  return projectRows.map((p) => {
    const stats = projectTotals.get(p.id) ?? {
      chatCount: 0,
      fileCount: 0,
      bytes: 0,
    };
    return {
      id: p.id,
      type: "project",
      name: p.name,
      bytes: stats.bytes,
      fileCount: stats.fileCount,
      secondaryCount: stats.chatCount,
      secondaryLabel: `${stats.chatCount} ${pluralize(stats.chatCount, "chat")}`,
      updatedAt: p.updatedAt.toISOString(),
      deletesFiles: false,
      href: ROUTES.PROJECTS.detail(p.id),
    };
  });
}

/**
 * Maps workflow rows, run counts, and attachment totals into storage entity items.
 *
 * @param workflowRows - Workflow metadata rows
 * @param workflowRunRows - Run count rows per workflow
 * @param workflowAttRows - Attachment aggregation rows per workflow
 * @returns Storage breakdown items for workflows
 */
export function buildWorkflowEntities(
  workflowRows: StorageNamedEntityRow[],
  workflowRunRows: StorageWorkflowRunRow[],
  workflowAttRows: StorageWorkflowAttRow[],
): StorageEntityItem[] {
  const runCountMap = new Map(
    workflowRunRows.map((r) => [r.workflowId, toNonNegativeNumber(r.count)]),
  );
  const wfTotals = new Map<string, FileTotals>();

  for (const row of workflowAttRows) {
    if (!row.workflowId) continue;
    const prev = wfTotals.get(row.workflowId) ?? { fileCount: 0, bytes: 0 };
    prev.fileCount += toNonNegativeNumber(row.fileCount);
    prev.bytes += toNonNegativeNumber(row.bytes);
    wfTotals.set(row.workflowId, prev);
  }

  return workflowRows.map((wf) => {
    const stats = wfTotals.get(wf.id) ?? { fileCount: 0, bytes: 0 };
    const runCount = runCountMap.get(wf.id) ?? 0;
    return {
      id: wf.id,
      type: "workflow",
      name: wf.name,
      bytes: stats.bytes,
      fileCount: stats.fileCount,
      secondaryCount: runCount,
      secondaryLabel: `${runCount} ${pluralize(runCount, "run")}`,
      updatedAt: wf.updatedAt.toISOString(),
      deletesFiles: true,
      href: ROUTES.WORKFLOWS.AUTOMATIONS.detail(wf.id),
    };
  });
}

/**
 * Maps knowledgebase rows and document aggregation rows into storage entity items.
 *
 * @param kbRows - Knowledgebase metadata rows
 * @param kbDocRows - Document count and byte aggregation rows per KB
 * @returns Storage breakdown items for knowledgebases
 */
export function buildKbEntities(
  kbRows: StorageNamedEntityRow[],
  kbDocRows: StorageKbDocAggRow[],
): StorageEntityItem[] {
  const kbDocMap = new Map(
    kbDocRows.map((r) => [
      r.kbId,
      {
        fileCount: toNonNegativeNumber(r.fileCount),
        bytes: toNonNegativeNumber(r.bytes),
      },
    ]),
  );

  return kbRows.map((kb) => {
    const stats = kbDocMap.get(kb.id) ?? { fileCount: 0, bytes: 0 };
    return {
      id: kb.id,
      type: "knowledgebase",
      name: kb.name,
      bytes: stats.bytes,
      fileCount: stats.fileCount,
      secondaryCount: stats.fileCount,
      secondaryLabel: `${stats.fileCount} ${pluralize(stats.fileCount, "document")}`,
      updatedAt: kb.updatedAt.toISOString(),
      deletesFiles: true,
      href: ROUTES.KNOWLEDGEBASES.detail(kb.id),
    };
  });
}

/**
 * Maps agent rows and rolled-up chat totals into storage entity items.
 *
 * @param agentRows - Agent metadata rows
 * @param agentTotals - Rolled-up chat/file/byte totals per agent
 * @returns Storage breakdown items for agents
 */
export function buildAgentEntities(
  agentRows: StorageNamedEntityRow[],
  agentTotals: Map<string, EntityTotals>,
): StorageEntityItem[] {
  return agentRows.map((a) => {
    const stats = agentTotals.get(a.id) ?? {
      chatCount: 0,
      fileCount: 0,
      bytes: 0,
    };
    return {
      id: a.id,
      type: "agent",
      name: a.name,
      bytes: stats.bytes,
      fileCount: stats.fileCount,
      secondaryCount: stats.chatCount,
      secondaryLabel: `${stats.chatCount} ${pluralize(stats.chatCount, "chat")}`,
      updatedAt: a.updatedAt.toISOString(),
      deletesFiles: false,
      href: ROUTES.AGENTS.detail(a.id),
    };
  });
}

/**
 * Sorts workspace storage entities by the selected sort mode.
 */
export function compareEntities(
  a: StorageEntityItem,
  b: StorageEntityItem,
  sort: StorageSort,
) {
  switch (sort) {
    case "size_desc":
      return (
        b.bytes - a.bytes ||
        b.fileCount - a.fileCount ||
        b.updatedAt.localeCompare(a.updatedAt)
      );
    case "newest":
      return b.updatedAt.localeCompare(a.updatedAt);
    case "oldest":
      return a.updatedAt.localeCompare(b.updatedAt);
    case "name_asc":
      return a.name.localeCompare(b.name);
  }
}
