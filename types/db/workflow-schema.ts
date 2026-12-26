import type {
  workflow,
  workflowRun,
  workflowTranslation,
} from "@/drizzle/schemas/workflow-schema";

/** Selected database row for a workflow translation job. */
export type WorkflowTranslation = typeof workflowTranslation.$inferSelect;

/** Selected database row for a workflow definition. */
export type WorkflowRow = typeof workflow.$inferSelect;

/** Selected database row for a workflow run execution. */
export type WorkflowRunRow = typeof workflowRun.$inferSelect;

/** Lightweight workflow run row omitting large JSON execution blobs. */
export type WorkflowRunSummaryRow = Omit<
  WorkflowRunRow,
  "initialData" | "nodeStates" | "contextData"
>;
