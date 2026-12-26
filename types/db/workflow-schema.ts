import type {
  workflow,
  workflowRun,
  workflowTranslation,
} from "@/drizzle/schemas/workflow-schema";

export type WorkflowTranslation = typeof workflowTranslation.$inferSelect;

export type WorkflowRow = typeof workflow.$inferSelect;

export type WorkflowRunRow = typeof workflowRun.$inferSelect;

export type WorkflowRunSummaryRow = Omit<
  WorkflowRunRow,
  "initialData" | "nodeStates" | "contextData"
>;
