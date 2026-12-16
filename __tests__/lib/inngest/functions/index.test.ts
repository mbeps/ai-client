import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/inngest/functions/chat-response", () => ({ generateChatResponse: "chat" }));
vi.mock("@/lib/inngest/functions/kb-ingest", () => ({ ingestKbDocumentFunction: "ingest" }));
vi.mock("@/lib/inngest/functions/kb-reindex", () => ({ reindexKbFunction: "reindex" }));
vi.mock("@/lib/inngest/functions/translation", () => ({ executeTranslationWorkflow: "translation" }));
vi.mock("@/lib/inngest/functions/workflow-run", () => ({ executeWorkflowRun: "workflow" }));

import { inngestFunctions } from "@/lib/inngest/functions";

describe("inngestFunctions", () => {
  it("registers all workflow and document handlers", () => {
    expect(inngestFunctions).toEqual(["workflow", "chat", "ingest", "reindex", "translation"]);
  });
});
