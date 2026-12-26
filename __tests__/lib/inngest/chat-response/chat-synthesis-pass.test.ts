import { beforeEach, describe, expect, it, vi } from "vitest";

const mockStreamText = vi.hoisted(() => vi.fn());
const mockConsumeModelStream = vi.hoisted(() => vi.fn());
const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

vi.mock("ai", () => ({
  streamText: mockStreamText,
  isStepCount: vi.fn().mockReturnValue("step-count-checker"),
}));

vi.mock("@/lib/inngest/chat-response/chat-stream-consumer", () => ({
  consumeModelStream: mockConsumeModelStream,
}));

vi.mock("@/lib/logger", () => ({
  getLogger: () => mockLogger,
}));

import {
  buildCompletedToolsMessages,
} from "@/lib/inngest/chat-response/build-completed-tools-messages";
import { needsFallbackSynthesis } from "@/lib/inngest/chat-response/needs-fallback-synthesis";
import {
  runSynthesisFallbackPass,
} from "@/lib/inngest/chat-response/run-synthesis-fallback-pass";

describe("chat-synthesis-pass", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("needsFallbackSynthesis", () => {
    it("returns false if aborted", () => {
      expect(needsFallbackSynthesis(true, "", 1)).toBe(false);
    });

    it("returns false if accumulatedText is non-empty", () => {
      expect(needsFallbackSynthesis(false, "Some answer", 1)).toBe(false);
      expect(needsFallbackSynthesis(false, "   non-empty   ", 2)).toBe(false);
    });

    it("returns false if completedToolsCount is 0", () => {
      expect(needsFallbackSynthesis(false, "", 0)).toBe(false);
    });

    it("returns true when not aborted, text is empty, and tools executed", () => {
      expect(needsFallbackSynthesis(false, "", 1)).toBe(true);
      expect(needsFallbackSynthesis(false, "   ", 3)).toBe(true);
    });
  });

  describe("runSynthesisFallbackPass", () => {
    const mockChat = vi.fn().mockReturnValue("chat-model-instance");
    const mockResolved = {
      sdkProvider: {
        chat: mockChat,
      },
    };

    it("runs synthesis pass with reasoningEffort header and artifact tools", async () => {
      const abortController = new AbortController();
      mockStreamText.mockReturnValue({
        fullStream: "mock-stream",
      });
      mockConsumeModelStream.mockResolvedValue({
        accumulatedText: "Synthesized report",
        accumulatedReasoning: "Deep synthesis logic",
      });

      const result = await runSynthesisFallbackPass({
        chatId: "chat-123",
        finalMessages: [{ role: "user", content: "Write a report" } as any],
        completedTools: [
          {
            toolCallId: "call-1",
            toolName: "web_search",
            args: { query: "vitest" },
            result: "Search results text",
          },
        ],
        hasArtifactTool: true,
        artifactTools: { manage_artifact: {} as any },
        resolved: mockResolved as any,
        resolvedModelId: "gpt-4o",
        abortController,
        systemPrompt: "You are an assistant",
        emit: vi.fn(),
        toolSourceMap: {},
        reasoningEffort: "high",
      });

      expect(result).toEqual({
        text: "Synthesized report",
        reasoning: "Deep synthesis logic",
      });

      expect(mockStreamText).toHaveBeenCalledWith(
        expect.objectContaining({
          headers: { "x-ai-client-reasoning-effort": "high" },
          instructions: "You are an assistant",
          tools: { manage_artifact: {} },
        }),
      );
    });

    it("handles tools with object or null results and undefined reasoningEffort", async () => {
      const abortController = new AbortController();
      mockStreamText.mockReturnValue({
        fullStream: "mock-stream",
      });
      mockConsumeModelStream.mockResolvedValue({
        accumulatedText: "Response without artifact tools",
        accumulatedReasoning: "",
      });

      const result = await runSynthesisFallbackPass({
        chatId: "chat-456",
        finalMessages: [],
        completedTools: [
          {
            toolCallId: "call-2",
            toolName: "calculator",
            args: { expr: "2+2" },
            result: { calculated: 4 },
          },
          {
            toolCallId: "call-3",
            toolName: "empty_tool",
            args: {},
            result: null,
          },
        ],
        hasArtifactTool: false,
        artifactTools: undefined,
        resolved: mockResolved as any,
        resolvedModelId: "claude-3-5",
        abortController,
        systemPrompt: "System",
        emit: vi.fn(),
        toolSourceMap: {},
      });

      expect(result).toEqual({
        text: "Response without artifact tools",
        reasoning: "",
      });

      expect(mockStreamText).toHaveBeenCalledWith(
        expect.objectContaining({
          headers: undefined,
          tools: undefined,
        }),
      );
    });

    it("catches streamText failure and logs warning, returning empty result", async () => {
      const abortController = new AbortController();
      mockStreamText.mockImplementation(() => {
        throw new Error("Stream connection failed");
      });

      const result = await runSynthesisFallbackPass({
        chatId: "chat-err",
        finalMessages: [],
        completedTools: [],
        hasArtifactTool: false,
        artifactTools: undefined,
        resolved: mockResolved as any,
        resolvedModelId: "gpt-4o",
        abortController,
        systemPrompt: "System",
        emit: vi.fn(),
        toolSourceMap: {},
      });

      expect(result).toEqual({ text: "", reasoning: "" });
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining("Synthesis fallback pass encountered error"),
        expect.objectContaining({ error: "Stream connection failed" }),
      );
    });

    it("catches non-Error streamText failure and converts to string", async () => {
      const abortController = new AbortController();
      mockStreamText.mockImplementation(() => {
        throw "String error";
      });

      const result = await runSynthesisFallbackPass({
        chatId: "chat-err-string",
        finalMessages: [],
        completedTools: [],
        hasArtifactTool: false,
        artifactTools: undefined,
        resolved: mockResolved as any,
        resolvedModelId: "gpt-4o",
        abortController,
        systemPrompt: "System",
        emit: vi.fn(),
        toolSourceMap: {},
      });

      expect(result).toEqual({ text: "", reasoning: "" });
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining("Synthesis fallback pass encountered error"),
        expect.objectContaining({ error: "String error" }),
      );
    });

    it("deduplicates completedTools by toolCallId and gates artifactTools when manage_artifact requires approval", async () => {
      mockStreamText.mockReturnValue({
        stream: (async function* () {
          yield { type: "text-delta", text: "Done" };
        })(),
      });
      const controller = new AbortController();

      await runSynthesisFallbackPass({
        chatId: "chat-dedup",
        finalMessages: [{ role: "user", content: "hi" }],
        completedTools: [
          { toolCallId: "tc-1", toolName: "search", args: { q: "a" }, result: "r1" },
          { toolCallId: "tc-1", toolName: "search", args: { q: "a" }, result: "r2" },
        ],
        hasArtifactTool: true,
        artifactTools: { manage_artifact: { execute: vi.fn() } },
        resolved: { sdkProvider: { chat: vi.fn().mockReturnValue("m") } },
        resolvedModelId: "gpt-4o",
        abortController: controller,
        systemPrompt: "System",
        emit: vi.fn(),
        toolSourceMap: {},
        toolApproval: { manage_artifact: "user-approval" },
      });

      const call = mockStreamText.mock.calls[0][0];
      expect(call.tools).toBeUndefined();
      const assistantMsg = call.messages.find((m: any) => m.role === "assistant");
      expect(assistantMsg.content).toHaveLength(1);
      const toolMsg = call.messages.find((m: any) => m.role === "tool");
      expect(toolMsg.content).toHaveLength(1);
      expect(toolMsg.content[0].output.value).toBe("r2");
    });

    it("returns empty array from buildCompletedToolsMessages when tools list is empty", () => {
      expect(buildCompletedToolsMessages([])).toEqual([]);
    });

    it("catches synthState.streamError thrown during synthesis fallback pass", async () => {
      mockStreamText.mockReturnValueOnce({
        stream: (async function* () {})(),
      });
      mockConsumeModelStream.mockResolvedValueOnce({
        accumulatedText: "partial",
        accumulatedReasoning: "",
        aborted: false,
        pendingApprovals: [],
        streamError: new Error("synth stream failure"),
      });

      const res = await runSynthesisFallbackPass({
        chatId: "chat-synth-err",
        finalMessages: [{ role: "user", content: "hi" }],
        completedTools: [],
        hasArtifactTool: false,
        artifactTools: {},
        resolved: { sdkProvider: { chat: vi.fn().mockReturnValue("m") } },
        resolvedModelId: "gpt-4o",
        abortController: new AbortController(),
        systemPrompt: "System",
        emit: vi.fn(),
        toolSourceMap: {},
      });

      expect(res).toEqual({ text: "", reasoning: "" });
    });
  });
});
