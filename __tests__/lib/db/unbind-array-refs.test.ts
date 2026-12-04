import { describe, expect, it, vi } from "vitest";
import {
  clearWorkflowNodeAgentId,
  unbindWorkflowNodeJsonArray,
} from "@/lib/db/unbind-array-refs";

describe("unbind-array-refs", () => {
  it("returns early without querying when ids array is empty", async () => {
    const tx = {
      update: vi.fn(),
      select: vi.fn(),
    };

    await unbindWorkflowNodeJsonArray(tx, "user-1", "subagentIds", []);
    await clearWorkflowNodeAgentId(tx, "user-1", []);

    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.select).not.toHaveBeenCalled();
  });
});
