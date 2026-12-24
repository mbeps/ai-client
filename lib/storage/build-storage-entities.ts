import { ROUTES } from "@/config/routes";
import type {
  StorageEntityItem,
  StorageSort,
} from "@/types/settings/storage-stats";

export interface StorageChatRow {
  id: string;
  title: string | null;
  projectId: string | null;
  projectName: string | null;
  agentId: string | null;
  updatedAt: Date;
}

export interface StorageCountRow {
  chatId: string;
  count: number;
}

export interface StorageChatAttRow {
  chatId: string;
  fileCount: number;
  bytes: string;
}

export interface StorageNamedEntityRow {
  id: string;
  name: string;
  updatedAt: Date;
}

export interface StorageWorkflowRunRow {
  workflowId: string;
  count: number;
}

export interface StorageWorkflowAttRow {
  workflowId: string | null;
  fileCount: number;
  bytes: string;
}

export interface StorageKbDocAggRow {
  kbId: string;
  fileCount: number;
  bytes: string;
}

interface EntityTotals {
  chatCount: number;
  fileCount: number;
  bytes: number;
}

interface FileTotals {
  fileCount: number;
  bytes: number;
}

function toNonNegativeNumber(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function pluralize(count: number, singular: string): string {
  return count === 1 ? singular : `${singular}s`;
}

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
