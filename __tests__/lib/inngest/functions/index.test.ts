import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/inngest/functions/chat-response", () => ({ generateChatResponse: "chat" }));
vi.mock("@/lib/inngest/functions/dispatch-scheduled-workflows", () => ({
  dispatchScheduledWorkflows: "schedule",
}));
vi.mock("@/lib/inngest/functions/sweep-orphan-attachments", () => ({
  sweepOrphanAttachments: "sweep",
}));
vi.mock("@/lib/inngest/functions/kb-ingest", () => ({ ingestKbDocumentFunction: "ingest" }));
vi.mock("@/lib/inngest/functions/kb-reindex", () => ({ reindexKbFunction: "reindex" }));
vi.mock("@/lib/inngest/functions/translation", () => ({ executeTranslationWorkflow: "translation" }));
vi.mock("@/lib/inngest/functions/workflow-run", () => ({ executeWorkflowRun: "workflow" }));

import { inngestFunctions } from "@/lib/inngest/functions";

describe("inngestFunctions", () => {
  it("registers event handlers and scheduled jobs", () => {
    expect(inngestFunctions).toEqual([
      "schedule",
      "workflow",
      "chat",
      "ingest",
      "reindex",
      "sweep",
      "translation",
    ]);
  });
});
