import { describe, expect, it, vi } from "vitest";
import { parseMessageMetadata } from "@/lib/chat/parse-message-metadata";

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

describe("parseMessageMetadata", () => {
  it("normalizes only unfinished delegate results from stopped runs", () => {
    const unchanged = [
      null,
      {
        toolName: "other",
        result: { parts: [{ type: "text", state: "streaming" }] },
      },
      { toolName: "delegate_task", result: null },
      { toolName: "delegate_task", result: [] },
      { toolName: "delegate_task", result: { interrupted: true, parts: [] } },
      { toolName: "delegate_task", result: {} },
      {
        toolName: "delegate_task",
        result: {
          parts: [
            null,
            [],
            {},
            { type: "text", state: "done" },
            { type: "tool-x", state: "output-available" },
          ],
        },
      },
    ];
    const unfinished = [
      { type: "text", state: "streaming" },
      { type: "reasoning", state: "streaming" },
      ...[
        "input-streaming",
        "input-available",
        "approval-requested",
        "approval-responded",
      ].map((state) => ({ type: "tool-x", state })),
      { type: "dynamic-tool", state: "input-streaming" },
    ];
    const results = [
      ...unchanged,
      ...unfinished.map((part) => ({
        toolName: "delegate_task",
        result: { parts: [part] },
      })),
    ];
    const parse = (stopped: boolean) =>
      parseMessageMetadata(
        JSON.stringify({
          stopped,
          toolCalls: [{ toolCallId: "call" }],
          toolResults: results,
        }),
      ).toolData?.toolResults;

    expect(parse(false)).toEqual(results);
    const stoppedResults = parse(true);
    expect(stoppedResults?.slice(0, unchanged.length)).toEqual(unchanged);
    expect(stoppedResults?.slice(unchanged.length)).toEqual(
      unfinished.map((part) =>
        expect.objectContaining({
          result: expect.objectContaining({
            interrupted: true,
            parts: [
              expect.objectContaining({
                state: part.type === "text" || part.type === "reasoning"
                  ? "done"
                  : "output-error",
              }),
            ],
          }),
        }),
      ),
    );
  });

  it("preserves only nonempty stopped run identifiers", () => {
    for (const stoppedRunId of [undefined, "", 42]) {
      expect(
        parseMessageMetadata(JSON.stringify({ stoppedRunId })).stoppedRunId,
      ).toBeUndefined();
    }
    expect(
      parseMessageMetadata(JSON.stringify({ stoppedRunId: "run-1" })).stoppedRunId,
    ).toBe("run-1");
  });

  it("returns default values when metadata is null or undefined", () => {
    const result = parseMessageMetadata(null);
    expect(result).toEqual({
      promptMeta: null,
      toolData: null,
      modelId: null,
      selectedServerIds: null,
      selectedTools: null,
      selectedKbIds: null,
      selectedSkillIds: null,
      reasoning: undefined,
      usage: null,
      finishReason: null,
      stopped: false,
      durationMs: null,
      approvalMode: undefined,
      pendingApprovals: [],
      approvalRound: 0,
      parentUserMessageId: null,
      promptIds: undefined,
    });
  });

  it("parses model, usage, finishReason, and durationMs from JSON", () => {
    const raw = JSON.stringify({
      model: "claude-3-5-sonnet",
      finishReason: "stop",
      durationMs: 1420,
      usage: {
        promptTokens: 50,
        completionTokens: 100,
        totalTokens: 150,
      },
    });

    const result = parseMessageMetadata(raw);
    expect(result.modelId).toBe("claude-3-5-sonnet");
    expect(result.finishReason).toBe("stop");
    expect(result.durationMs).toBe(1420);
    expect(result.usage).toEqual({
      promptTokens: 50,
      completionTokens: 100,
      totalTokens: 150,
    });
  });

  it("handles legacy metadata without usage or timing data", () => {
    const raw = JSON.stringify({
      model: "gpt-4",
    });

    const result = parseMessageMetadata(raw);
    expect(result.modelId).toBe("gpt-4");
    expect(result.usage).toBeNull();
    expect(result.finishReason).toBeNull();
    expect(result.durationMs).toBeNull();
  });

  it("handles malformed JSON gracefully without throwing", () => {
    const result = parseMessageMetadata("not-valid-json{");
    expect(result.modelId).toBeNull();
    expect(result.usage).toBeNull();
  });

  it("returns empty default when parsed JSON is a primitive number or non-object", () => {
    const resultNum = parseMessageMetadata("42");
    expect(resultNum.modelId).toBeNull();

    const resultStr = parseMessageMetadata('"primitive string"');
    expect(resultStr.modelId).toBeNull();
  });

  it("uses a non-string metadata value as-is instead of JSON-parsing it", () => {
    // Runtime guard: the declared type is `string | null | undefined`, but the
    // `typeof metadata === "string"` ternary has a live non-string arm. If it
    // were removed, JSON.parse would coerce the object to "[object Object]"
    // and throw, yielding the empty defaults.
    const result = parseMessageMetadata({
      model: "gpt-5",
    } as unknown as string);

    expect(result.modelId).toBe("gpt-5");
  });

  it("builds promptMeta only when both promptId and userContent are strings", () => {
    const both = parseMessageMetadata(
      JSON.stringify({ promptId: "p-1", userContent: "Summarise this" }),
    );
    expect(both.promptMeta).toEqual({
      promptId: "p-1",
      promptIds: ["p-1"],
      userContent: "Summarise this",
    });

    // Multiple promptIds array parsing
    const multi = parseMessageMetadata(
      JSON.stringify({
        promptIds: ["p-1", "p-2"],
        userContent: "Summarise this",
      }),
    );
    expect(multi.promptMeta).toEqual({
      promptId: "p-1",
      promptIds: ["p-1", "p-2"],
      userContent: "Summarise this",
    });

    // promptId is a string but userContent is not, so the guard must fail.
    const partial = parseMessageMetadata(
      JSON.stringify({ promptId: "p-1", userContent: 42 }),
    );
    expect(partial.promptMeta).toBeNull();

    // userContent is string but no promptId or promptIds present
    const noPromptId = parseMessageMetadata(
      JSON.stringify({ userContent: "hello with no promptId" }),
    );
    expect(noPromptId.promptMeta).toBeNull();

    // promptIds is empty array
    const emptyPromptIds = parseMessageMetadata(
      JSON.stringify({ userContent: "hello", promptIds: [] }),
    );
    expect(emptyPromptIds.promptMeta).toBeNull();
  });

  it("parses subagents configuration fields when present", () => {
    const raw = JSON.stringify({
      subagentsEnabled: true,
      subagentModelId: "gpt-4o",
      subagentIds: ["builtin:researcher", "custom-1"],
    });

    const result = parseMessageMetadata(raw);
    expect(result.subagentsEnabled).toBe(true);
    expect(result.subagentModelId).toBe("gpt-4o");
    expect(result.subagentIds).toEqual(["builtin:researcher", "custom-1"]);
  });

  it("preserves empty subagentIds array and returns undefined when absent or non-array", () => {
    expect(
      parseMessageMetadata(JSON.stringify({ subagentIds: [] })).subagentIds,
    ).toEqual([]);
    expect(parseMessageMetadata(JSON.stringify({})).subagentIds).toBeUndefined();
    expect(
      parseMessageMetadata(JSON.stringify({ subagentIds: null })).subagentIds,
    ).toBeUndefined();
    expect(
      parseMessageMetadata(JSON.stringify({ subagentIds: "builtin:researcher" }))
        .subagentIds,
    ).toBeUndefined();
  });

  it("returns toolData with an empty toolResults array when toolResults is not an array", () => {
    const result = parseMessageMetadata(
      JSON.stringify({
        toolCalls: [{ toolCallId: "tc-1", toolName: "search_web" }],
        toolResults: "not-an-array",
      }),
    );

    expect(result.toolData).toEqual({
      toolCalls: [{ toolCallId: "tc-1", toolName: "search_web" }],
      toolResults: [],
    });
  });

  it("passes through toolResults untouched when it is an array", () => {
    const toolCalls = [{ toolCallId: "tc-1", toolName: "search_web" }];
    const toolResults = [{ toolCallId: "tc-1", output: "a result" }];

    const result = parseMessageMetadata(
      JSON.stringify({ toolCalls, toolResults }),
    );

    expect(result.toolData).toEqual({ toolCalls, toolResults });
  });

  it("returns null toolData when toolCalls is an empty array", () => {
    const result = parseMessageMetadata(
      JSON.stringify({ toolCalls: [], toolResults: [{ toolCallId: "tc-1" }] }),
    );

    expect(result.toolData).toBeNull();
  });

  it("returns null for every field when no recognised keys are present", () => {
    const result = parseMessageMetadata(JSON.stringify({ unrelated: true }));

    expect(result.promptMeta).toBeNull();
    expect(result.toolData).toBeNull();
    expect(result.modelId).toBeNull();
    expect(result.selectedServerIds).toBeNull();
    expect(result.selectedTools).toBeNull();
    expect(result.selectedKbIds).toBeNull();
    expect(result.reasoning).toBeUndefined();
    expect(result.finishReason).toBeNull();
    expect(result.durationMs).toBeNull();
  });

  it("reads selection arrays, reasoning, finishReason and durationMs when present", () => {
    const result = parseMessageMetadata(
      JSON.stringify({
        selectedServerIds: ["srv-1", "srv-2"],
        selectedTools: ["manage_artifact", "search_web"],
        selectedKbIds: ["kb-1"],
        selectedSkillIds: ["skill-a", "skill-b"],
        reasoning: "The user wants a diagram.",
        finishReason: "length",
        durationMs: 87,
      }),
    );

    expect(result.selectedServerIds).toEqual(["srv-1", "srv-2"]);
    expect(result.selectedTools).toEqual(["manage_artifact", "search_web"]);
    expect(result.selectedKbIds).toEqual(["kb-1"]);
    expect(result.selectedSkillIds).toEqual(["skill-a", "skill-b"]);
    expect(result.reasoning).toBe("The user wants a diagram.");
    expect(result.finishReason).toBe("length");
    expect(result.durationMs).toBe(87);
  });

  it("parses valid uiSnapshots and filters forbidden or non-string entries", () => {
    expect(
      parseMessageMetadata(JSON.stringify({ uiSnapshots: "invalid" }))
        .uiSnapshots,
    ).toBeUndefined();
    expect(
      parseMessageMetadata(JSON.stringify({ uiSnapshots: ["bad"] }))
        .uiSnapshots,
    ).toBeUndefined();
    expect(
      parseMessageMetadata(
        JSON.stringify({
          uiSnapshots: {
            __proto__: "ignored",
            badNum: 123,
          },
        }),
      ).uiSnapshots,
    ).toBeUndefined();
    expect(
      parseMessageMetadata(
        JSON.stringify({
          uiSnapshots: {
            valid: '{"root":"card"}',
            badNum: 123,
          },
        }),
      ).uiSnapshots,
    ).toEqual({ valid: '{"root":"card"}' });
  });

  it("parses valid reasoningEffort values and rejects invalid ones", () => {
    expect(
      parseMessageMetadata(JSON.stringify({ reasoningEffort: "high" })).reasoningEffort,
    ).toBe("high");
    expect(
      parseMessageMetadata(JSON.stringify({ reasoningEffort: "off" })).reasoningEffort,
    ).toBe("off");
    expect(
      parseMessageMetadata(JSON.stringify({ reasoningEffort: "invalid" })).reasoningEffort,
    ).toBeUndefined();
    expect(
      parseMessageMetadata(JSON.stringify({ reasoningEffort: 42 })).reasoningEffort,
    ).toBeUndefined();
  });

  it("keeps an empty selectedSkillIds array rather than nulling it", () => {
    // [] IS an array, so the Array.isArray arm must win even though the array
    // is empty. A `||` based guard would wrongly return null here.
    const result = parseMessageMetadata(JSON.stringify({ selectedSkillIds: [] }));

    expect(result.selectedSkillIds).toEqual([]);
  });

  it("nulls selectedSkillIds when the key is absent", () => {
    const result = parseMessageMetadata(JSON.stringify({ selectedKbIds: ["kb-1"] }));

    expect(result.selectedSkillIds).toBeNull();
  });

  it("nulls selectedSkillIds when the value is present but not an array", () => {
    const result = parseMessageMetadata(
      JSON.stringify({ selectedSkillIds: "skill-a" }),
    );

    expect(result.selectedSkillIds).toBeNull();
  });

  it("nulls selectedSkillIds when the value is null", () => {
    const result = parseMessageMetadata(
      JSON.stringify({ selectedSkillIds: null }),
    );

    expect(result.selectedSkillIds).toBeNull();
  });

  it("returns every default when the metadata JSON is malformed", () => {
    const result = parseMessageMetadata("{ not json");

    expect(result.selectedSkillIds).toBeNull();
    expect(result.selectedKbIds).toBeNull();
    expect(result.modelId).toBeNull();
    expect(result.usage).toBeNull();
  });

  it("sums prompt and completion tokens when totalTokens is absent", () => {
    const result = parseMessageMetadata(
      JSON.stringify({
        usage: { promptTokens: 30, completionTokens: 12 },
      }),
    );

    expect(result.usage).toEqual({
      promptTokens: 30,
      completionTokens: 12,
      totalTokens: 42,
    });
  });

  it("reads legacy inputTokens and outputTokens field names", () => {
    const result = parseMessageMetadata(
      JSON.stringify({
        usage: { inputTokens: 11, outputTokens: 9 },
      }),
    );

    expect(result.usage).toEqual({
      promptTokens: 11,
      completionTokens: 9,
      totalTokens: 20,
    });
  });

  it("treats a missing completion count as zero when summing totals", () => {
    const result = parseMessageMetadata(
      JSON.stringify({ usage: { promptTokens: 30 } }),
    );

    expect(result.usage).toEqual({
      promptTokens: 30,
      completionTokens: undefined,
      totalTokens: 30,
    });
  });

  it("treats a missing prompt count as zero when summing totals", () => {
    const result = parseMessageMetadata(
      JSON.stringify({ usage: { completionTokens: 12 } }),
    );

    expect(result.usage).toEqual({
      promptTokens: undefined,
      completionTokens: 12,
      totalTokens: 12,
    });
  });

  it("leaves every token undefined for an empty usage object", () => {
    const result = parseMessageMetadata(JSON.stringify({ usage: {} }));

    // usage is an object, so a usage object is still returned, but with no
    // counts and no derivable total.
    expect(result.usage).toEqual({
      promptTokens: undefined,
      completionTokens: undefined,
      totalTokens: undefined,
    });
  });

  it("returns null usage when usage is a truthy non-object", () => {
    const result = parseMessageMetadata(JSON.stringify({ usage: "many-tokens" }));

    expect(result.usage).toBeNull();
  });

  it("logs the stringified throwable and returns defaults on a non-Error throw", () => {
    vi.spyOn(JSON, "parse").mockImplementationOnce(() => {
      throw "explode";
    });

    const result = parseMessageMetadata("{valid-looking}");

    // A non-Error throwable has no .message, so String(e) is used instead.
    expect(mockLog.error).toHaveBeenCalledWith(
      "Failed to parse message metadata: {error}",
      { error: "explode" },
    );
    expect(result).toEqual({
      promptMeta: null,
      toolData: null,
      modelId: null,
      selectedServerIds: null,
      selectedTools: null,
      selectedKbIds: null,
      selectedSkillIds: null,
      reasoning: undefined,
      usage: null,
      finishReason: null,
      stopped: false,
      durationMs: null,
      approvalMode: undefined,
      pendingApprovals: [],
      approvalRound: 0,
      parentUserMessageId: null,
      promptIds: undefined,
    });

    vi.restoreAllMocks();
  });

  it("reads assistantId from agentId first with legacy assistantId fallback", () => {
    expect(
      parseMessageMetadata(JSON.stringify({ agentId: "ag-1" })).assistantId,
    ).toBe("ag-1");
    expect(
      parseMessageMetadata(JSON.stringify({ assistantId: "as-1" })).assistantId,
    ).toBe("as-1");
    expect(
      parseMessageMetadata(
        JSON.stringify({ agentId: "ag-1", assistantId: "as-1" }),
      ).assistantId,
    ).toBe("ag-1");
    expect(
      parseMessageMetadata(JSON.stringify({ agentId: 123 })).assistantId,
    ).toBeUndefined();
  });

  it("extracts promptIds even when userContent is absent", () => {
    expect(
      parseMessageMetadata(JSON.stringify({ promptIds: ["p1", 42] })).promptIds,
    ).toEqual(["p1"]);
    expect(
      parseMessageMetadata(
        JSON.stringify({ promptIds: [], promptId: "p2" }),
      ).promptIds,
    ).toEqual(["p2"]);
    expect(
      parseMessageMetadata(
        JSON.stringify({ promptIds: [123], promptId: "p2" }),
      ).promptIds,
    ).toEqual(["p2"]);
    expect(
      parseMessageMetadata(JSON.stringify({ promptIds: [] })).promptIds,
    ).toBeUndefined();
  });

  it("logs the Error message rather than the stringified error on a JSON syntax error", () => {
    const result = parseMessageMetadata("{oops");

    expect(mockLog.error).toHaveBeenCalledWith(
      "Failed to parse message metadata: {error}",
      expect.objectContaining({ error: expect.any(String) }),
    );
    expect(result.modelId).toBeNull();
  });

  it("parses valid compaction metadata with optional fields omitted or invalid", () => {
    const result = parseMessageMetadata(
      JSON.stringify({
        compaction: {
          compactedCount: 3.9,
          originalTokens: "bad",
          compactedTokens: null,
          model: 123,
          auto: "yes",
        },
      }),
    );

    expect(result.compaction).toEqual({
      compactedCount: 3,
      originalTokens: undefined,
      compactedTokens: undefined,
      model: undefined,
      auto: undefined,
    });

    const full = parseMessageMetadata(
      JSON.stringify({
        compaction: {
          compactedCount: 4,
          originalTokens: 12000,
          compactedTokens: 1500,
          model: "gpt-4o",
          auto: true,
        },
      }),
    );

    expect(full.compaction).toEqual({
      compactedCount: 4,
      originalTokens: 12000,
      compactedTokens: 1500,
      model: "gpt-4o",
      auto: true,
    });
  });

  it("returns undefined compaction when compactedCount is negative or non-numeric", () => {
    const negative = parseMessageMetadata(
      JSON.stringify({ compaction: { compactedCount: -1 } }),
    );
    expect(negative.compaction).toBeUndefined();

    const nonNumeric = parseMessageMetadata(
      JSON.stringify({ compaction: { compactedCount: "2" } }),
    );
    expect(nonNumeric.compaction).toBeUndefined();
  });

  it("parses valid pendingApprovals, approvalRound, parentUserMessageId, and approvalMode", () => {
    const raw = JSON.stringify({
      approvalMode: "auto",
      approvalRound: 2.8,
      parentUserMessageId: "user-msg-1",
      pendingApprovals: [
        {
          approvalId: "app-1",
          toolCallId: "tc-1",
          toolName: "create_skill",
          serverName: "Built-in",
          serverId: "srv-1",
          subagentId: "sub-1",
          subagentName: "Researcher",
          args: { name: "test" },
          reason: "Needs permission",
          signature: "sig-123",
        },
        // Invalid entries should be filtered out
        null,
        { approvalId: "", toolCallId: "tc-2", toolName: "x", signature: "s" },
        { approvalId: "app-3", toolCallId: "", toolName: "x", signature: "s" },
        { approvalId: "app-4", toolCallId: "tc-4", toolName: "", signature: "s" },
        { approvalId: "app-5", toolCallId: "tc-5", toolName: "x", signature: 123 },
      ],
    });

    const result = parseMessageMetadata(raw);

    expect(result.approvalMode).toBe("auto");
    expect(result.approvalRound).toBe(2);
    expect(result.parentUserMessageId).toBe("user-msg-1");
    expect(result.pendingApprovals).toEqual([
      {
        approvalId: "app-1",
        toolCallId: "tc-1",
        toolName: "create_skill",
        serverName: "Built-in",
        serverId: "srv-1",
        subagentId: "sub-1",
        subagentName: "Researcher",
        args: { name: "test" },
        reason: "Needs permission",
        signature: "sig-123",
      },
    ]);
  });

  it("defaults invalid or missing approvalMode, approvalRound, parentUserMessageId, and pendingApprovals", () => {
    const raw = JSON.stringify({
      approvalMode: "invalid-mode",
      approvalRound: -3,
      parentUserMessageId: 42,
      pendingApprovals: "not-an-array",
    });

    const result = parseMessageMetadata(raw);

    expect(result.approvalMode).toBeUndefined();
    expect(result.approvalRound).toBe(0);
    expect(result.parentUserMessageId).toBeNull();
    expect(result.pendingApprovals).toEqual([]);

    const askResult = parseMessageMetadata(
      JSON.stringify({ approvalMode: "ask", pendingApprovals: [{ approvalId: "a", toolCallId: "t", toolName: "n", signature: "s" }] }),
    );
    expect(askResult.approvalMode).toBe("ask");
    expect(askResult.pendingApprovals).toEqual([
      {
        approvalId: "a",
        toolCallId: "t",
        toolName: "n",
        serverName: undefined,
        serverId: undefined,
        subagentId: undefined,
        subagentName: undefined,
        args: undefined,
        reason: undefined,
        signature: "s",
      },
    ]);
  });
});
