import { describe, expect, it } from "vitest";
import { resolveWorkflowToolApprovalMap } from "@/lib/workflows/workflow-tool-approval";

describe("resolveWorkflowToolApprovalMap", () => {
  it("gates delegate_task with user-approval when effective mode is ask", () => {
    const map = resolveWorkflowToolApprovalMap(
      ["delegate_task", "read_sheet"],
      "inherit",
      { toolApprovalMode: "ask", autoApprovedTools: [] },
      { delegate_task: "Internal", read_sheet: "ExcelMCP" },
    );

    expect(map.delegate_task).toBe("user-approval");
    expect(map.read_sheet).toBe("user-approval");
  });

  it("gates delegate_task when node overrides mode to ask", () => {
    const map = resolveWorkflowToolApprovalMap(
      ["delegate_task"],
      "ask",
      { toolApprovalMode: "auto", autoApprovedTools: [] },
      { delegate_task: "Internal" },
    );

    expect(map.delegate_task).toBe("user-approval");
  });

  it("allows delegate_task without prompt when explicitly listed in autoApprovedTools", () => {
    const mapById = resolveWorkflowToolApprovalMap(
      ["delegate_task"],
      "ask",
      {
        toolApprovalMode: "ask",
        autoApprovedTools: ["internal:tool:delegate_task"],
      },
      { delegate_task: "Internal" },
    );
    expect(mapById.delegate_task).toBe("not-applicable");

    const mapByName = resolveWorkflowToolApprovalMap(
      ["delegate_task"],
      "ask",
      {
        toolApprovalMode: "ask",
        autoApprovedTools: ["delegate_task"],
      },
      { delegate_task: "Internal" },
    );
    expect(mapByName.delegate_task).toBe("not-applicable");
  });

  it("marks delegate_task as not-applicable when effective mode is auto", () => {
    const map = resolveWorkflowToolApprovalMap(
      ["delegate_task"],
      "inherit",
      { toolApprovalMode: "auto", autoApprovedTools: [] },
      { delegate_task: "Internal" },
    );

    expect(map.delegate_task).toBe("not-applicable");
  });
});
