import { describe, expect, it } from "vitest";
import { findParkedPendingApprovals } from "@/lib/chat/find-parked-pending-approvals";
import type { Message } from "@/types/message/message";

function makeMsg(
  id: string,
  role: "user" | "assistant",
  pendingApprovals: Array<{
    approvalId: string;
    toolCallId: string;
    toolName: string;
    signature: string;
  }> = [],
): Message {
  return {
    id,
    chatId: "chat-1",
    role,
    content: "",
    parentId: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    metadata:
      pendingApprovals.length > 0
        ? JSON.stringify({ pendingApprovals })
        : null,
  };
}

describe("findParkedPendingApprovals", () => {
  it("returns null for an empty thread", () => {
    expect(findParkedPendingApprovals([])).toBeNull();
  });

  it("returns parked approvals from the trailing assistant message", () => {
    const approvals = [
      {
        approvalId: "app-1",
        toolCallId: "tc-1",
        toolName: "web_search",
        signature: "sig-1",
      },
    ];
    const thread = [
      makeMsg("u-1", "user"),
      makeMsg("a-1", "assistant", approvals),
    ];

    expect(findParkedPendingApprovals(thread)).toEqual({
      messageId: "a-1",
      approvals,
    });
  });

  it("stops scanning at the latest assistant message when it has no pending approvals", () => {
    const thread = [
      makeMsg("u-1", "user"),
      makeMsg("a-1", "assistant", [
        {
          approvalId: "app-1",
          toolCallId: "tc-1",
          toolName: "web_search",
          signature: "sig-1",
        },
      ]),
      makeMsg("u-2", "user"),
      makeMsg("a-2", "assistant"),
    ];

    expect(findParkedPendingApprovals(thread)).toBeNull();
  });

  it("skips trailing user messages to inspect the latest assistant message", () => {
    const approvals = [
      {
        approvalId: "app-2",
        toolCallId: "tc-2",
        toolName: "fetch_url",
        signature: "sig-2",
      },
    ];
    const thread = [
      makeMsg("a-1", "assistant", approvals),
      makeMsg("u-2", "user"),
    ];

    expect(findParkedPendingApprovals(thread)).toEqual({
      messageId: "a-1",
      approvals,
    });
  });
});
