import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildStreamingMermaidArtifacts,
  checkCanUpdateArtifact,
  collectMessageArtifacts,
  collectStreamingToolArtifacts,
  collectSubagentSteps,
  extractClosedMermaidBlocksKey,
  findArtifactIndex,
  updateArtifactMetadata,
} from "@/components/chat/artifact-panel-helpers";
import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { Chat } from "@/types/chat/chat";
import type { Message } from "@/types/message/message";
import type { ToolCallState } from "@/types/tool/tool-call";

const { reportError } = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: reportError } }));

const message: Message = {
  id: "message-1", content: "", role: "assistant", createdAt: new Date(0),
  parentId: null, childrenIds: [], metadata: null,
};
const artifact: ArtifactData = {
  id: "draft", messageId: message.id, title: "Draft", type: "markdown", content: "# Draft",
};
const draftResult = {
  toolCallId: "draft-call", toolName: "manage_artifact", result: { artifact },
};
const sheetResult = {
  toolCallId: "sheet-call", toolName: "export_sheet",
  result: { s3Persisted: true, attachmentId: "sheet-file", fileName: "report.xlsx" },
};

function metadataChat(metadata: string | null): Chat {
  return {
    id: "chat-1", title: "Chat", updatedAt: new Date(0), currentLeafId: message.id,
    messages: { [message.id]: { ...message, metadata } },
  };
}

describe("artifact panel data", () => {
  it("combines persisted drafts and attachment-backed spreadsheets without duplicates", () => {
    const metadata = JSON.stringify({ toolResults: [draftResult, sheetResult, {
      toolCallId: "report-call", toolName: "export",
      result: { url: "https://example.test/report.pdf" },
    }] });
    const second = { ...message, id: "duplicate", metadata };
    const { artifacts, seenIds } = collectMessageArtifacts([{ ...message, metadata }, second]);
    expect(artifacts).toEqual([
      artifact,
      {
        id: "att-art:sheet-file", messageId: message.id, title: "report.xlsx",
        type: "spreadsheet", attachmentId: "sheet-file", content: "",
      },
    ]);
    expect([...seenIds]).toEqual(["draft", "att-art:sheet-file"]);
  });

  it("keeps the persisted version when the current stream repeats an artifact", () => {
    const newDraft = { ...artifact, id: "new", title: "New" };
    const calls: ToolCallState[] = [
      { ...draftResult, status: "complete", args: {} },
      { ...sheetResult, status: "complete", args: {} },
      { toolCallId: "new-call", toolName: "manage_artifact", status: "complete", args: {}, result: { artifact: newDraft } },
    ];
    const persisted = new Set(["draft"]);
    expect(collectStreamingToolArtifacts(calls, persisted, 1)).toEqual([
      { ...newDraft, messageId: "streaming" },
      {
        id: "att-art:sheet-file", messageId: "streaming", title: "report.xlsx",
        type: "spreadsheet", attachmentId: "sheet-file", content: "",
      },
    ]);
    expect(collectStreamingToolArtifacts(calls, new Set(["draft", "new", "att-art:sheet-file"]), 3)).toEqual([]);
    expect([...persisted]).toEqual(["draft"]);
  });

  it("previews only closed Mermaid fences and deduplicates by ID and content", () => {
    const one = "graph TD\nA --> B";
    const two = "graph TD\nB --> C";
    const three = "graph TD\nC --> D";
    const text = `\`\`\`mermaid\n${one}\n\`\`\`\n\`\`\`mermaid\n${two}\n\`\`\`\n\`\`\`mermaid\n${three}\n\`\`\`\n\`\`\`mermaid\nunfinished`;
    expect(extractClosedMermaidBlocksKey("\`\`\`mermaid\nunfinished")).toBe("");
    const key = extractClosedMermaidBlocksKey(text);
    expect(buildStreamingMermaidArtifacts(key, [{ ...artifact, content: `  ${one}  ` }], new Set(["assistant-1-mermaid-1"]), "assistant-1")).toEqual([{
      id: "assistant-1-mermaid-2", type: "mermaid", title: "Mermaid Diagram 3",
      messageId: "assistant-1", content: three,
    }]);
    expect(buildStreamingMermaidArtifacts(key, [], new Set([
      "assistant-1-mermaid-0", "assistant-1-mermaid-1", "assistant-1-mermaid-2",
    ]), "assistant-1")).toEqual([]);
  });

  it("keeps live subagent state when a persisted trace with the same ID exists", () => {
    const call = {
      toolCallId: "worker", toolName: "delegate_task",
      args: { role: "planner", taskBrief: "Plan the release" },
    };
    const finished = {
      ...message, metadata: JSON.stringify({ toolCalls: [call], toolResults: [{ ...call, result: "Finished" }] }),
    };
    const live: ToolCallState = { ...call, status: "calling" };
    const tool: ToolCallState = { toolCallId: "tool", toolName: "search", status: "calling" };
    const user = { ...finished, role: "user" as const };
    expect(collectSubagentSteps([user], [tool]).size).toBe(0);
    expect(collectSubagentSteps([finished], []).get("worker")).toMatchObject({ result: "Finished", state: "done" });
    expect(collectSubagentSteps([finished], [live, tool]).get("worker")).toMatchObject({ state: "running" });
  });

  it("matches the persisted equivalent of a provisional artifact and rejects unrelated drafts", () => {
    const provisional = { ...artifact, id: "temporary", messageId: "streaming" };
    expect(findArtifactIndex([provisional], artifact)).toBe(0);
    expect(findArtifactIndex([{ ...artifact, id: "old-id" }], artifact)).toBe(0);
    expect(findArtifactIndex([provisional], { ...artifact, content: "different revision" })).toBe(-1);
    expect(findArtifactIndex([provisional], { ...artifact, title: "different title" })).toBe(-1);
    expect(findArtifactIndex([provisional], { ...artifact, type: "html" })).toBe(-1);
  });

  it("allows edits only to the latest artifact with a message and artifact ID", () => {
    expect(checkCanUpdateArtifact(2, 0, artifact)).toBe(false);
    expect(checkCanUpdateArtifact(2, 1, { ...artifact, messageId: undefined })).toBe(false);
    expect(checkCanUpdateArtifact(1, 0, { ...artifact, id: "" })).toBe(false);
    expect(checkCanUpdateArtifact(2, 1, artifact)).toBe(true);
  });
});

describe("persisting a Canvas edit", () => {
  beforeEach(() => reportError.mockClear());

  it("updates only the matching tool payload and preserves its JSON-string representation", async () => {
    const persisted = vi.fn().mockResolvedValue({ ok: true, value: undefined });
    const other = { ...draftResult, result: { artifact: { ...artifact, id: "other" } } };
    const wrapped = { ...draftResult, result: JSON.stringify(draftResult.result) };
    const invalid = { toolCallId: "invalid", result: "{ bad json" };
    updateArtifactMetadata(
      metadataChat(JSON.stringify({ toolResults: [other, wrapped, invalid], reasoning: "keep" })),
      "chat-1", artifact, "# Edited", persisted,
    );
    expect(persisted).toHaveBeenCalledExactlyOnceWith("chat-1", message.id, expect.any(String));
    const saved = JSON.parse(persisted.mock.calls[0][2]);
    expect(saved.reasoning).toBe("keep");
    expect(saved.toolResults).toEqual([
      other,
      { ...wrapped, result: JSON.stringify({ artifact: { ...artifact, content: "# Edited" } }) },
      invalid,
    ]);
    await Promise.resolve();
    expect(reportError).not.toHaveBeenCalled();
  });

  it.each([null, "bad JSON", "null", "{}", '{"toolResults":[{"result":42}]}'])(
    "does not persist an edit when metadata has no matching tool result (%s)",
    (metadata) => {
      const persist = vi.fn();
      updateArtifactMetadata(metadataChat(metadata), "chat-1", artifact, "Edited", persist);
      expect(persist).not.toHaveBeenCalled();
    },
  );

  it("does not attempt a write without an owning message", () => {
    const persist = vi.fn();
    updateArtifactMetadata(undefined, "chat-1", artifact, "Edited", persist);
    updateArtifactMetadata(metadataChat(null), "chat-1", null, "Edited", persist);
    updateArtifactMetadata(metadataChat(null), "chat-1", { ...artifact, id: "" }, "Edited", persist);
    expect(persist).not.toHaveBeenCalled();
  });
});
