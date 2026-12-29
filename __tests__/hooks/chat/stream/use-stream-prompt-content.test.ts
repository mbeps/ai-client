import { beforeEach, describe, expect, it, vi } from "vitest";
import { PROMPTS } from "@/config/prompts";
import {
  buildMetadata,
  resolveContent,
} from "@/hooks/chat/stream/use-stream-prompt-content";
import { resolveMcpPrompt } from "@/lib/chat/resolve-mcp-prompt";
import { useAppStore } from "@/lib/store/use-app-store";

const mockToastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: {
    error: mockToastError,
  },
}));

vi.mock("@/lib/chat/resolve-mcp-prompt", () => ({
  resolveMcpPrompt: vi.fn(),
}));

const mockLog = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  getLogger: vi.fn(() => mockLog),
  logger: mockLog,
}));

describe("buildMetadata", () => {
  it("includes reasoningEffort when provided", () => {
    const meta = buildMetadata({
      model: "o3-mini",
      selectedServerIds: ["srv-1"],
      selectedTools: ["tool-1"],
      reasoningEffort: "high",
    });

    expect(meta.model).toBe("o3-mini");
    expect(meta.selectedServerIds).toEqual(["srv-1"]);
    expect(meta.selectedTools).toEqual(["tool-1"]);
    expect(meta.reasoningEffort).toBe("high");
  });

  it("omits reasoningEffort when undefined", () => {
    const meta = buildMetadata({
      model: "gpt-4o",
      selectedServerIds: [],
      selectedTools: [],
    });

    expect(meta.reasoningEffort).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(meta, "reasoningEffort")).toBe(false);
  });

  it("includes assistantId, subagents, and knowledgebases when provided", () => {
    const meta = buildMetadata({
      model: "o3-mini",
      selectedServerIds: [],
      selectedTools: [],
      selectedAssistantId: "asst-1",
      selectedKbIds: ["kb-1"],
      selectedSkillIds: ["skill-1"],
      subagentsEnabled: true,
      subagentModelId: "worker-1",
      reasoningEffort: "low",
      approvalMode: "auto",
    });

    expect(meta.agentId).toBe("asst-1");
    expect(meta.assistantId).toBeUndefined();
    expect(meta.selectedKbIds).toEqual(["kb-1"]);
    expect(meta.selectedSkillIds).toEqual(["skill-1"]);
    expect(meta.subagentsEnabled).toBe(true);
    expect(meta.subagentModelId).toBe("worker-1");
    expect(meta.reasoningEffort).toBe("low");
    expect(meta.approvalMode).toBe("auto");
  });

  it("includes subagentIds when provided (including empty array) and omits when undefined", () => {
    const withIds = buildMetadata({
      model: "gpt-4o",
      selectedServerIds: [],
      selectedTools: [],
      subagentIds: ["builtin:researcher", "custom-1"],
    });
    expect(withIds.subagentIds).toEqual(["builtin:researcher", "custom-1"]);

    const withEmpty = buildMetadata({
      model: "gpt-4o",
      selectedServerIds: [],
      selectedTools: [],
      subagentIds: [],
    });
    expect(withEmpty.subagentIds).toEqual([]);

    const withoutIds = buildMetadata({
      model: "gpt-4o",
      selectedServerIds: [],
      selectedTools: [],
    });
    expect(Object.prototype.hasOwnProperty.call(withoutIds, "subagentIds")).toBe(
      false,
    );
  });

  it("sets hasAttachments when attachments are non-empty", () => {
    const withAtt = buildMetadata({
      model: "gpt-4o",
      selectedServerIds: [],
      selectedTools: [],
      attachments: [
        {
          id: "att-1",
          name: "doc.pdf",
          size: 100,
          type: "application/pdf",
        } as never,
      ],
    });
    expect(withAtt.hasAttachments).toBe(true);

    const withoutAtt = buildMetadata({
      model: "gpt-4o",
      selectedServerIds: [],
      selectedTools: [],
      attachments: [],
    });
    expect(withoutAtt.hasAttachments).toBeUndefined();
  });
});

describe("resolveContent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      prompts: [
        { id: "local-1", content: "Local prompt 1" } as never,
        { id: "local-empty", content: "" } as never,
      ],
    });
  });

  it("returns original content when selectedPromptIds is empty", async () => {
    const meta: Record<string, unknown> = {};
    const res = await resolveContent("Hello", [], meta);
    expect(res).toEqual({ fullContent: "Hello" });
    expect(meta).toEqual({});
  });

  it("skips malformed mcp prompt IDs and empty/missing local prompts without calling resolveMcpPrompt", async () => {
    const meta: Record<string, unknown> = {};
    const res = await resolveContent(
      "Hello",
      ["mcp:", "mcp:srv", "mcp::name", "mcp:srv:", "local-empty", "missing-id"],
      meta,
    );

    expect(resolveMcpPrompt).not.toHaveBeenCalled();
    expect(mockToastError).not.toHaveBeenCalled();
    expect(res).toEqual({ fullContent: "Hello" });
    expect(meta.promptIds).toEqual([]);
  });

  it("fetches multiple MCP prompts concurrently while preserving order", async () => {
    let resolveFirst!: (val: { ok: true; value: string }) => void;
    let resolveSecond!: (val: { ok: true; value: string }) => void;

    vi.mocked(resolveMcpPrompt)
      .mockImplementationOnce(
        () =>
          new Promise<{ ok: true; value: string }>((r) => {
            resolveFirst = r;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<{ ok: true; value: string }>((r) => {
            resolveSecond = r;
          }),
      );

    const meta: Record<string, unknown> = {};
    const promise = resolveContent(
      "User input",
      ["mcp:s1:p1", "local-1", "mcp:s2:p2:sub"],
      meta,
    );

    await vi.waitFor(() => {
      expect(resolveMcpPrompt).toHaveBeenCalledTimes(2);
    });
    expect(resolveMcpPrompt).toHaveBeenNthCalledWith(1, "s1", "p1");
    expect(resolveMcpPrompt).toHaveBeenNthCalledWith(2, "s2", "p2:sub");

    resolveSecond({ ok: true, value: "Second MCP" });
    resolveFirst({ ok: true, value: "First MCP" });

    const res = await promise;
    const sep = PROMPTS.COMPOSITION.SLASH_PROMPT_SEPARATOR;
    expect(res.fullContent).toBe(
      `First MCP${sep}Local prompt 1${sep}Second MCP${sep}User input`,
    );
    expect(meta.promptIds).toEqual(["mcp:s1:p1", "local-1", "mcp:s2:p2:sub"]);
    expect(meta.promptId).toBe("mcp:s1:p1");
    expect(meta.userContent).toBe("User input");
  });

  it("shows the MCP failure detail and sends the original message", async () => {
    vi.mocked(resolveMcpPrompt).mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Prompt not found" },
    });

    const metadata: Record<string, unknown> = {};
    await expect(
      resolveContent("User input", ["mcp:s1:p1"], metadata),
    ).resolves.toEqual({ fullContent: "User input" });
    expect(metadata.promptIds).toEqual([]);
    expect(mockToastError).toHaveBeenCalledWith(
      "Failed to load MCP prompt. Sending message without it.",
      { description: "Prompt not found" },
    );
  });

  it("toasts and omits failed MCP prompt chunks while keeping valid ones", async () => {
    vi.mocked(resolveMcpPrompt).mockRejectedValueOnce(new Error("MCP down"));

    const meta: Record<string, unknown> = {};
    const res = await resolveContent(
      "User input",
      ["mcp:s1:p1", "local-1"],
      meta,
    );

    expect(mockToastError).toHaveBeenCalledWith(
      "Failed to load MCP prompt. Sending message without it.",
    );
    const sep = PROMPTS.COMPOSITION.SLASH_PROMPT_SEPARATOR;
    expect(res.fullContent).toBe(`Local prompt 1${sep}User input`);
    expect(meta.promptIds).toEqual(["local-1"]);
  });
});
