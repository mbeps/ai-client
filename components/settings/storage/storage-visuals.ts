import {
  Bot,
  Database,
  File,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  FolderKanban,
  GitBranch,
  Image as ImageIcon,
  type LucideIcon,
  MessageSquare,
  Unlink,
} from "lucide-react";
import type {
  StorageEntityType,
  StorageFileCategory,
  StorageSource,
} from "@/types/settings/storage-stats";

export interface SourceVisualMeta {
  label: string;
  shortLabel: string;
  color: string;
  icon: LucideIcon;
  description: string;
}

export interface CategoryVisualMeta {
  label: string;
  color: string;
  icon: LucideIcon;
  tintClass: string;
}

export const STORAGE_SOURCE_ORDER: readonly StorageSource[] = [
  "chat",
  "kb",
  "workflow",
  "unlinked",
];

export const STORAGE_CATEGORY_ORDER: readonly StorageFileCategory[] = [
  "image",
  "pdf",
  "document",
  "spreadsheet",
  "other",
];

export const STORAGE_SOURCE_META: Record<StorageSource, SourceVisualMeta> = {
  chat: {
    label: "Chat Attachments",
    shortLabel: "Chats",
    color: "var(--chart-1)",
    icon: MessageSquare,
    description: "Files shared in conversations",
  },
  kb: {
    label: "Knowledge Bases",
    shortLabel: "Knowledge",
    color: "var(--chart-2)",
    icon: Database,
    description: "Indexed documents for RAG",
  },
  workflow: {
    label: "Workflow Files",
    shortLabel: "Workflows",
    color: "var(--chart-3)",
    icon: GitBranch,
    description: "Run inputs and outputs",
  },
  unlinked: {
    label: "Unlinked Uploads",
    shortLabel: "Unlinked",
    color: "var(--chart-4)",
    icon: Unlink,
    description: "Staged files not attached yet",
  },
};

export const STORAGE_CATEGORY_META: Record<
  StorageFileCategory,
  CategoryVisualMeta
> = {
  image: {
    label: "Images",
    color: "var(--chart-1)",
    icon: ImageIcon,
    tintClass: "bg-orange-500/10 text-orange-600 dark:text-orange-400",
  },
  pdf: {
    label: "PDFs",
    color: "var(--chart-5)",
    icon: FileText,
    tintClass: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  },
  document: {
    label: "Documents",
    color: "var(--chart-2)",
    icon: FolderArchive,
    tintClass: "bg-teal-500/10 text-teal-600 dark:text-teal-400",
  },
  spreadsheet: {
    label: "Spreadsheets",
    color: "var(--chart-4)",
    icon: FileSpreadsheet,
    tintClass: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  },
  other: {
    label: "Other",
    color: "var(--chart-3)",
    icon: File,
    tintClass: "bg-slate-500/10 text-slate-600 dark:text-slate-400",
  },
};

export function formatSharePercent(part: number, total: number): string {
  if (total <= 0 || part <= 0) return "0%";
  const pct = (part / total) * 100;
  return pct > 0 && pct < 1 ? "<1%" : `${Math.round(pct)}%`;
}

export interface EntityVisualMeta {
  label: string;
  singularLabel: string;
  color: string;
  icon: LucideIcon;
  tintClass: string;
}

export const STORAGE_ENTITY_ORDER: readonly StorageEntityType[] = [
  "chat",
  "project",
  "workflow",
  "knowledgebase",
  "agent",
];

export const STORAGE_ENTITY_META: Record<StorageEntityType, EntityVisualMeta> =
  {
    chat: {
      label: "Chats",
      singularLabel: "chat",
      color: "var(--chart-1)",
      icon: MessageSquare,
      tintClass: "bg-orange-500/10 text-orange-600 dark:text-orange-400",
    },
    project: {
      label: "Projects",
      singularLabel: "project",
      color: "var(--chart-4)",
      icon: FolderKanban,
      tintClass: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    },
    workflow: {
      label: "Workflows",
      singularLabel: "workflow",
      color: "var(--chart-3)",
      icon: GitBranch,
      tintClass: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
    },
    knowledgebase: {
      label: "Knowledge Bases",
      singularLabel: "knowledge base",
      color: "var(--chart-2)",
      icon: Database,
      tintClass: "bg-teal-500/10 text-teal-600 dark:text-teal-400",
    },
    agent: {
      label: "Agents",
      singularLabel: "agent",
      color: "var(--chart-5)",
      icon: Bot,
      tintClass: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
    },
  };
