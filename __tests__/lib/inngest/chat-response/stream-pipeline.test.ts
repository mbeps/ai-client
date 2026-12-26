import { describe, expect, it, vi } from "vitest";

const mockConsumeModelStream = vi.hoisted(() => vi.fn());
vi.mock("@/lib/inngest/chat-response/chat-stream-consumer", () => ({
  consumeModelStream: mockConsumeModelStream,
}));

vi.mock("@/lib/chat/cleanup-staged-attachments", () => ({
  reconcileStagedAttachments: vi.fn(),
}));
vi.mock("@/lib/chat/persist-response", () => ({
  saveOrUpdateAssistantResponse: vi.fn(),
}));
vi.mock("@/lib/inngest/chat-response/complete-assistant-response/complete-assistant-response", () => ({
  completeAssistantResponse: vi.fn(),
}));
vi.mock("@/lib/inngest/chat-response/run-synthesis-fallback-pass", () => ({
  runSynthesisFallbackPass: vi.fn(),
}));

import { executeModelStreamPipeline } from "@/lib/inngest/chat-response/stream-pipeline";

describe("executeModelStreamPipeline", () => {
  it("rethrows streamState.streamError when consumeModelStream reports one", async () => {
    const boom = new Error("stream boom");
    mockConsumeModelStream.mockResolvedValueOnce({
      accumulatedText: "partial",
      accumulatedReasoning: "",
      aborted: false,
      pendingApprovals: [],
      streamError: boom,
    });

    await expect(
      executeModelStreamPipeline({
        chatId: "chat-1",
        assistantMessageId: "asst-1",
        userMessageId: "user-1",
        resolvedModelId: "model-1",
        abortController: new AbortController(),
        emit: vi.fn() as any,
        toolSourceMap: {},
        toolServerIdMap: {},
        finalMessages: [] as any,
        hasArtifactTool: false,
        artifactTools: {},
        resolved: {} as any,
        systemPrompt: "",
        allTools: undefined,
        result: {
          stream: (async function* () {})(),
          finishReason: Promise.resolve("stop"),
          usage: Promise.resolve(undefined),
        } as any,
        accumulator: {
          accumulatedText: "",
          accumulatedReasoning: "",
          completedTools: [],
        } as any,
        persistAbortedResponse: vi.fn(),
        assistantRowState: { persisted: false },
        approvalRound: 0,
      }),
    ).rejects.toThrow("stream boom");
  });
});
