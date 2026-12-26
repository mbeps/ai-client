import type { WorkflowRunStatus } from "@/types/workflows/workflow";

/** Ingestion lifecycle status for a knowledgebase document. */
export type KbDocumentStatus = "pending" | "processing" | "ready" | "failed";

/** Lifecycle status for an asynchronous workflow translation job. */
export type WorkflowTranslationStatus =
  | "pending"
  | "translating"
  | "completed"
  | "failed";

/** Total and enabled item counts for a toggleable workspace configuration resource. */
export interface EnabledCountSummary {
  total: number;
  enabled: number;
}

/** Aggregate size, chunk, token, and status counts for knowledgebase documents. */
export interface KbDocumentStats {
  total: number;
  bytes: number;
  chunks: number;
  tokens: number;
  byStatus: Record<KbDocumentStatus, number>;
}

/** Single day's activity count for time-series dashboard charts. */
export interface DailyActivityPoint {
  /** ISO calendar date in `YYYY-MM-DD` format (UTC). */
  date: string;
  count: number;
}

/** Aggregated workspace metrics returned to the settings overview dashboard. */
export interface DashboardStats {
  workspace: {
    chats: number;
    messages: number;
    projects: number;
    agents: number;
    knowledgebases: number;
    workflows: number;
  };
  config: {
    providers: EnabledCountSummary;
    models: EnabledCountSummary;
    prompts: number;
    skills: EnabledCountSummary;
    memories: number;
    connectors: EnabledCountSummary;
  };
  attachments: {
    count: number;
    bytes: number;
  };
  kbDocuments: KbDocumentStats;
  workflowRuns: Record<WorkflowRunStatus, number>;
  workflowTranslations: Record<WorkflowTranslationStatus, number>;
  chatActivity30d: DailyActivityPoint[];
}
