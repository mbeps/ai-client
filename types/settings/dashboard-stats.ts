export type KbDocumentStatus = "pending" | "processing" | "ready" | "failed";

export type WorkflowRunStatus =
  | "pending"
  | "running"
  | "awaiting_review"
  | "awaiting_tool_approval"
  | "completed"
  | "failed";

export type WorkflowTranslationStatus =
  | "pending"
  | "translating"
  | "completed"
  | "failed";

export interface EnabledCountSummary {
  total: number;
  enabled: number;
}

export interface KbDocumentStats {
  total: number;
  bytes: number;
  chunks: number;
  tokens: number;
  byStatus: Record<KbDocumentStatus, number>;
}

export interface DailyActivityPoint {
  /** ISO calendar date in `YYYY-MM-DD` format (UTC). */
  date: string;
  count: number;
}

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
