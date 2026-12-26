import { describe, expect, it, vi } from "vitest";
import {
  applyCanvasToolEnforcement,
  extractWorkflowPendingApprovals,
  resolveWorkflowToolApprovalMap,
} from "@/lib/workflows/workflow-tool-approval";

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

    const mapByServerAndRaw = resolveWorkflowToolApprovalMap(
      ["srv1__raw_tool", "other_tool"],
      "ask",
      {
        toolApprovalMode: "ask",
        autoApprovedTools: ["srv-1:tool:raw_tool"],
      },
      { srv1__raw_tool: "MyServer", other_tool: "MyServer" },
      { srv1__raw_tool: "srv-1", other_tool: "srv-1" },
      { srv1__raw_tool: "raw_tool", other_tool: "other_raw" },
    );
    expect(mapByServerAndRaw.srv1__raw_tool).toBe("not-applicable");
    expect(mapByServerAndRaw.other_tool).toBe("user-approval");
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

  it("never lets workflow autoApprovedTools override user-blocked internal or MCP tools", () => {
    const map = resolveWorkflowToolApprovalMap(
      ["search_knowledge_base", "srv1__danger", "srv1__safe", "srv2__plain"],
      "ask",
      {
        toolApprovalMode: "ask",
        autoApprovedTools: [
          "search_knowledge_base",
          "srv-1:tool:danger",
          "srv-1:tool:safe",
          "srv-2:tool:plain",
        ],
      },
      {
        search_knowledge_base: "System",
        srv1__danger: "Srv1",
        srv1__safe: "Srv1",
        srv2__plain: "Srv2",
      },
      {
        srv1__danger: "srv-1",
        srv1__safe: "srv-1",
        srv2__plain: "srv-2",
      },
      {
        srv1__danger: "danger",
        srv1__safe: "safe",
        srv2__plain: "plain",
      },
      {
        internalToolOverrides: { search_knowledge_base: "block" },
        blockedMcpToolsByServer: { "srv-1": ["danger"] },
      },
    );

    expect(map.search_knowledge_base).toBe("user-approval");
    expect(map.srv1__danger).toBe("user-approval");
    expect(map.srv1__safe).toBe("not-applicable");
    expect(map.srv2__plain).toBe("not-applicable");

    // Falls back to runtime tool name when toolRawNameMap is omitted
    const fallbackMap = resolveWorkflowToolApprovalMap(
      ["srv1__danger"],
      "ask",
      { toolApprovalMode: "ask", autoApprovedTools: ["srv-1:tool:srv1__danger"] },
      { srv1__danger: "Srv1" },
      { srv1__danger: "srv-1" },
      undefined,
      { blockedMcpToolsByServer: { "srv-1": ["srv1__danger"] } },
    );
    expect(fallbackMap.srv1__danger).toBe("user-approval");
  });
});

describe("extractWorkflowPendingApprovals", () => {
  it("strips pending tool-call and tool-approval-request from any assistant message (not only last) while preserving auto-approved calls", () => {
    const res = extractWorkflowPendingApprovals({
      priorMessages: [{ role: "user", content: "Run both tools" }],
      responseMessages: [
        {
          role: "assistant",
          content: [
            {
              type: "tool-call",
              toolCallId: "tc-auto",
              toolName: "read_sheet",
              input: { sheet: "A" },
            },
            {
              type: "tool-call",
              toolCallId: "tc-gated",
              toolName: "write_cell",
              input: { cell: "A1" },
            },
            {
              type: "tool-approval-request",
              approvalId: "ap-auto",
              toolCallId: "tc-auto",
              isAutomatic: true,
            } as any,
            {
              type: "tool-approval-request",
              approvalId: "ap-gated",
              toolCallId: "tc-gated",
              reason: "Mutating cell",
            },
            {
              type: "tool-approval-request",
              approvalId: "ap-answered",
              toolCallId: "tc-auto",
            },
          ],
        },
        {
          role: "tool",
          content: [
            {
              type: "tool-result",
              toolCallId: "tc-auto",
              toolName: "read_sheet",
              output: { type: "json", value: { ok: true } },
            },
            {
              type: "tool-approval-response",
              approvalId: "ap-answered",
              approved: true,
            } as any,
          ],
        },
      ],
      toolSourceMap: { read_sheet: "ExcelMCP", write_cell: "ExcelMCP" },
      toolServerIdMap: { write_cell: "srv-1" },
    });

    expect(res.pendingApprovals).toHaveLength(1);
    expect(res.pendingApprovals[0]).toMatchObject({
      approvalId: "ap-gated",
      toolCallId: "tc-gated",
      toolName: "write_cell",
      reason: "Mutating cell",
    });

    const assistantMsg = res.approvalMessages.find((m) => m.role === "assistant");
    expect(assistantMsg).toBeDefined();
    const parts = assistantMsg!.content as Array<{ type: string; toolCallId?: string; approvalId?: string }>;
    expect(parts.some((p) => p.toolCallId === "tc-gated")).toBe(false);
    expect(parts.some((p) => p.approvalId === "ap-gated")).toBe(false);
    expect(parts.some((p) => p.type === "tool-call" && p.toolCallId === "tc-auto")).toBe(true);
    expect(res.approvalMessages.some((m) => m.role === "tool")).toBe(true);
  });

  it("drops assistant message completely when all parts are pending approvals and handles orphan approval requests", () => {
    const res = extractWorkflowPendingApprovals({
      priorMessages: [{ role: "user", content: "Run gated" }],
      responseMessages: [
        { role: "assistant", content: "text-only" },
        {
          role: "assistant",
          content: [
            { type: "tool-approval-request", approvalId: "ap-1", toolCallId: "tc-missing" },
          ],
        },
      ],
      toolSourceMap: {},
    });

    expect(res.pendingApprovals).toHaveLength(1);
    expect(res.pendingApprovals[0]).toMatchObject({
      approvalId: "ap-1",
      toolCallId: "tc-missing",
      toolName: "unknown",
      args: {},
    });
    expect(res.approvalMessages).toEqual([
      { role: "user", content: "Run gated" },
      { role: "assistant", content: "text-only" },
    ]);
  });
});

describe("applyCanvasToolEnforcement", () => {
  it("skips coercing type to 'ui' when args.sheets is present, and coerces non-sheet calls", async () => {
    const exec = vi.fn(async (args: Record<string, unknown>) => args);
    const wrapped = applyCanvasToolEnforcement(
      { manage_artifact: { execute: exec } as any },
      "ui",
    );

    const sheetArgs = { type: "spreadsheet", sheets: [{ name: "S1", data: [[1]] }] };
    await (wrapped.manage_artifact as any).execute(sheetArgs, {});
    expect(exec).toHaveBeenCalledWith(sheetArgs, {});

    const uiArgs = { content: '{"root":"a"}' };
    await (wrapped.manage_artifact as any).execute(uiArgs, {});
    expect(exec).toHaveBeenCalledWith({ ...uiArgs, type: "ui" }, {});
  });
});
