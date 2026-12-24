import { generateChatResponse } from "@/lib/inngest/functions/chat-response";
import { dispatchScheduledWorkflows } from "@/lib/inngest/functions/dispatch-scheduled-workflows";
import { ingestKbDocumentFunction } from "@/lib/inngest/functions/kb-ingest";
import { reindexKbFunction } from "@/lib/inngest/functions/kb-reindex";
import { sweepOrphanAttachments } from "@/lib/inngest/functions/sweep-orphan-attachments";
import { executeTranslationWorkflow } from "@/lib/inngest/functions/translation";
import { executeWorkflowRun } from "@/lib/inngest/functions/workflow-run";

/**
 * Array of all Inngest functions registered in the application.
 */
export const inngestFunctions = [
  dispatchScheduledWorkflows,
  executeWorkflowRun,
  generateChatResponse,
  ingestKbDocumentFunction,
  reindexKbFunction,
  sweepOrphanAttachments,
  executeTranslationWorkflow,
];
