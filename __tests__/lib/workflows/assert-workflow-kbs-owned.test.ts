import { beforeEach, describe, expect, it, vi } from "vitest";
import { assertWorkflowKbsOwned } from "@/lib/workflows/assert-workflow-kbs-owned";
import { filterOwnedKbIds } from "@/lib/knowledgebase/filter-owned-kb-ids";
import type { WorkflowNode } from "@/types/workflows/workflow";

vi.mock("@/lib/knowledgebase/filter-owned-kb-ids", () => ({
  filterOwnedKbIds: vi.fn(),
}));

describe("assertWorkflowKbsOwned", () => {
  beforeEach(() => vi.clearAllMocks());

  it("allows an empty selection without querying ownership", async () => {
    expect(await assertWorkflowKbsOwned("user", undefined, undefined)).toBe(true);
    expect(filterOwnedKbIds).not.toHaveBeenCalled();
  });

  it("deduplicates workflow and AI-node IDs before checking ownership", async () => {
    const nodes = [
      { data: { kind: "ai_step", knowledgeBaseIds: ["kb1", "kb2", ""] } },
      { data: { kind: "ai_step" } },
      { data: { kind: "other" } },
    ] as WorkflowNode[];
    vi.mocked(filterOwnedKbIds).mockResolvedValueOnce(["kb1", "kb2"]);
    expect(await assertWorkflowKbsOwned("user", ["kb1"], nodes)).toBe(true);
    expect(filterOwnedKbIds).toHaveBeenCalledWith("user", ["kb1", "kb2"]);
  });

  it("rejects a selection containing an unowned knowledge base", async () => {
    vi.mocked(filterOwnedKbIds).mockResolvedValueOnce([]);
    expect(await assertWorkflowKbsOwned("user", ["kb1"], [])).toBe(false);
  });
});
