import { describe, expect, it } from "vitest";
import type { UserModelOption } from "@/types/hooks/use-user-models";
import { calculateContextUsage } from "@/lib/chat/calculate-context-tokens";
import { estimateAttachmentTokens } from "@/lib/chat/estimate-attachment-tokens";
import { estimateTokens } from "@/lib/chat/estimate-tokens";
import { estimateToolContextTokens } from "@/lib/chat/estimate-tool-context-tokens";
import { formatTokens } from "@/lib/chat/format-tokens";
import type { Attachment } from "@/types/attachment/attachment";
import type { Message } from "@/types/message/message";

describe("calculate-context-tokens utility", () => {
  describe("estimateTokens", () => {
    it("returns 0 for empty or null strings", () => {
      expect(estimateTokens("")).toBe(0);
      expect(estimateTokens(null)).toBe(0);
      expect(estimateTokens(undefined)).toBe(0);
    });

    it("estimates tokens accurately based on character count", () => {
      // ~3.8 chars per token
      expect(estimateTokens("hello world")).toBe(3); // 11 chars -> 3 tokens
      expect(estimateTokens("a".repeat(380))).toBe(100);
    });
  });

  describe("estimateAttachmentTokens", () => {
    it("returns fixed vision estimate for images", () => {
      const imgAttachment: Attachment = {
        id: "att-1",
        name: "test.png",
        type: "image",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,...",
        sizeBytes: 50000,
        url: "https://example.com/test.png",
      };
      expect(estimateAttachmentTokens(imgAttachment)).toBe(800);
    });

    it("estimates based on extractedText when available", () => {
      const docAttachment: Attachment = {
        id: "att-2",
        name: "doc.pdf",
        type: "document",
        mimeType: "application/pdf",
        dataUrl: "",
        sizeBytes: 100000,
        url: "https://example.com/doc.pdf",
        extractedText: "Extracted text content from the document",
      };
      expect(estimateAttachmentTokens(docAttachment)).toBe(
        estimateTokens(docAttachment.extractedText),
      );
    });

    it("estimates based on sizeBytes when extractedText is absent", () => {
      const docAttachment: Attachment = {
        id: "att-3",
        name: "data.csv",
        type: "document",
        mimeType: "text/csv",
        dataUrl: "",
        sizeBytes: 4000,
      };
      expect(estimateAttachmentTokens(docAttachment)).toBe(1000); // 4000 / 4 = 1000
    });
  });

  describe("estimateToolContextTokens", () => {
    it("estimates tokens correctly for arguments and results", () => {
      expect(estimateToolContextTokens(undefined, undefined)).toBe(0);
      expect(estimateToolContextTokens({ query: "weather in Paris" })).toBeGreaterThan(0);
      expect(
        estimateToolContextTokens(
          { file: "test.txt" },
          { content: "Hello world this is test content" },
        ),
      ).toBeGreaterThan(0);
      expect(
        estimateToolContextTokens("string query", "string result"),
      ).toBeGreaterThan(0);
    });
  });

  describe("formatTokens", () => {
    it("formats small numbers directly", () => {
      expect(formatTokens(850)).toBe("850");
      expect(formatTokens(0)).toBe("0");
    });

    it("formats thousands as K", () => {
      expect(formatTokens(1200)).toBe("1.2K");
      expect(formatTokens(12400)).toBe("12.4K");
      expect(formatTokens(371500)).toBe("371.5K");
      expect(formatTokens(372000)).toBe("372K");
    });

    it("formats millions as M", () => {
      expect(formatTokens(1000000)).toBe("1M");
      expect(formatTokens(1500000)).toBe("1.5M");
      expect(formatTokens(20000000)).toBe("20M");
      expect(formatTokens(100000000)).toBe("100M");
    });

    it("formats billions as B", () => {
      expect(formatTokens(1000000000)).toBe("1B");
      expect(formatTokens(1500000000)).toBe("1.5B");
      expect(formatTokens(25000000000)).toBe("25B");
      expect(formatTokens(120000000000)).toBe("120B");
    });
  });

  describe("calculateContextUsage", () => {
    const mockModel: UserModelOption = {
      id: "gpt-4o",
      modelId: "gpt-4o",
      name: "GPT-4o",
      providerName: "OpenAI",
      contextWindow: 128000,
      capVision: true,
      capTools: true,
      modelType: "chat",
      pricing: { inputRatePer1m: 5, outputRatePer1m: 15 },
    };

    it("calculates baseline system overhead for empty state", () => {
      const result = calculateContextUsage({
        selectedModel: mockModel,
      });

      expect(result.maxTokens).toBe(128000);
      expect(result.totalTokens).toBeGreaterThan(0);
      expect(result.percentage).toBeLessThanOrEqual(1);
      expect(result.isNearLimit).toBe(false);
      expect(result.isExceeded).toBe(false);
    });

    it("calculates thread messages and tool metadata tokens", () => {
      const messages: Message[] = [
        {
          id: "msg-1",
          chatId: "chat-1",
          role: "user",
          content: "Hello AI, write me a story",
          parentId: null,
          childrenIds: [],
          createdAt: new Date(),
          metadata: null,
        },
        {
          id: "msg-2",
          chatId: "chat-1",
          role: "assistant",
          content: "Once upon a time in a digital world...",
          parentId: "msg-1",
          childrenIds: [],
          createdAt: new Date(),
          metadata: JSON.stringify({
            reasoning: "Let's formulate a nice story beginning",
            toolCalls: [
              {
                toolCallId: "tc-1",
                toolName: "search",
                args: { query: "story themes" },
              },
            ],
            toolResults: [
              {
                toolCallId: "tc-1",
                toolName: "search",
                result: "Relevant story themes",
              },
            ],
          }),
        },
      ];

      const result = calculateContextUsage({
        thread: messages,
        selectedModel: mockModel,
        input: "Can you continue the story?",
        toolNames: ["search", "manage_artifact"],
        mcpServerCount: 1,
      });

      expect(result.breakdown.messages).toBeGreaterThan(0);
      expect(result.breakdown.toolDefinitions).toBe(2 * 180 + 50); // 2 tools + 1 server overhead
      expect(result.breakdown.toolResults).toBeGreaterThan(0);
      expect(result.breakdown.draft).toBeGreaterThan(0);
      expect(result.totalTokens).toBeGreaterThan(
        result.breakdown.messages + result.breakdown.toolDefinitions,
      );
    });

    it("prices app_help (120) and search_app_tools (130) and treats deferred tools as 0 step-0 tokens", () => {
      const result = calculateContextUsage({
        selectedModel: mockModel,
        toolNames: [
          "app_help",
          "search_app_tools",
          "inspect_workspace",
          "manage_skill",
          "manage_project",
          "manage_agent",
          "manage_prompt",
          "manage_workflow",
          "internal:tool:manage_skill",
        ],
      });

      expect(result.breakdown.toolDefinitions).toBe(120 + 130);
    });

    it("handles delegate_task and manage_artifact tool results properly", () => {
      const messages: Message[] = [
        {
          id: "msg-delegate",
          chatId: "chat-1",
          role: "assistant",
          content: "Delegating task",
          parentId: null,
          childrenIds: [],
          createdAt: new Date(),
          metadata: JSON.stringify({
            toolCalls: [
              {
                toolCallId: "tc-sub",
                toolName: "delegate_task",
                args: {},
              },
            ],
            toolResults: [
              {
                toolCallId: "tc-sub",
                toolName: "delegate_task",
                result: { output: "Finished task in subagent" },
              },
              {
                toolCallId: "tc-art-with-title",
                toolName: "manage_artifact",
                result: { artifact: { title: "Custom Title" } },
              },
              {
                toolCallId: "tc-art-no-title",
                toolName: "manage_artifact",
                result: { artifact: {} },
              },
            ],
          }),
        },
      ];

      const result = calculateContextUsage({
        thread: messages,
        selectedModel: mockModel,
      });

      expect(result.breakdown.toolResults).toBeGreaterThan(0);
    });

    it("flags isNearLimit when tokens exceed 75% of context window", () => {
      const tinyModel: UserModelOption = {
        id: "tiny-model",
        modelId: "tiny-model",
        name: "Tiny",
        providerName: "Local",
        contextWindow: 1000,
        capVision: false,
        capTools: false,
        modelType: "chat",
        pricing: { inputRatePer1m: 0, outputRatePer1m: 0 },
      };

      const result = calculateContextUsage({
        selectedModel: tinyModel,
        input: "a".repeat(3200), // ~842 tokens
      });

      expect(result.percentage).toBeGreaterThanOrEqual(75);
      expect(result.isNearLimit).toBe(true);
    });

    it("accounts for selected skill content tokens in breakdown.skills", () => {
      // A selected skill with ~380 chars content ≈ 100 tokens
      const result = calculateContextUsage({
        selectedModel: mockModel,
        selectedSkillTokens: 100,
        availableSkillCount: 0,
      });

      expect(result.breakdown.skills).toBe(100);
      expect(result.totalTokens).toBeGreaterThanOrEqual(result.breakdown.skills);
    });

    it("accounts for available skill catalog tokens (~50 per skill)", () => {
      const result = calculateContextUsage({
        selectedModel: mockModel,
        selectedSkillTokens: 0,
        availableSkillCount: 4,
      });

      expect(result.breakdown.skills).toBe(200); // 4 * 50
    });

    it("combines selected and catalog skill tokens correctly", () => {
      const result = calculateContextUsage({
        selectedModel: mockModel,
        selectedSkillTokens: 300,
        availableSkillCount: 3,
      });

      // 300 (injected) + 3 * 50 (catalog) = 450
      expect(result.breakdown.skills).toBe(450);
    });

    it("includes skills tokens in the total", () => {
      const baseResult = calculateContextUsage({ selectedModel: mockModel });
      const withSkillsResult = calculateContextUsage({
        selectedModel: mockModel,
        selectedSkillTokens: 200,
        availableSkillCount: 2,
      });

      // skills = 200 + 2*50 = 300 added to total
      expect(withSkillsResult.totalTokens).toBe(baseResult.totalTokens + 300);
    });

    it("handles fallback token count when attachment has neither text nor size", () => {
      const emptyAtt = { id: "att-none", name: "unknown", type: "other" } as any;
      expect(estimateAttachmentTokens(emptyAtt)).toBe(100);
    });

    it("accounts for thread message attachments and draft attachments in calculation", () => {
      const msgAttachment: Attachment = {
        id: "att-msg",
        name: "file.bin",
        type: "other",
        mimeType: "application/octet-stream",
        sizeBytes: 800,
        dataUrl: "",
        url: "",
      };
      const draftAtt: Attachment = {
        id: "att-draft",
        name: "pic.png",
        type: "image",
        mimeType: "image/png",
        sizeBytes: 100,
        dataUrl: "",
        url: "",
      };

      const result = calculateContextUsage({
        selectedModel: mockModel,
        thread: [
          {
            id: "m1",
            role: "user",
            content: "hello",
            attachments: [msgAttachment],
          } as any,
        ],
        draftAttachments: [draftAtt],
      });

      expect(result.breakdown.files).toBeGreaterThan(0);
      expect(result.breakdown.draft).toBe(800); // 800 for image
    });

    it("flags isExceeded when tokens exceed context window and handles string args/results and < 1% display percentage", () => {
      const tinyModel: UserModelOption = {
        id: "tiny",
        modelId: "tiny",
        name: "Tiny",
        providerName: "Local",
        contextWindow: 10,
        capVision: false,
        capTools: false,
        modelType: "chat",
        pricing: { inputRatePer1m: 0, outputRatePer1m: 0 },
      };
      const result = calculateContextUsage({
        selectedModel: tinyModel,
        input: "a".repeat(100),
        thread: [
          {
            id: "m-1",
            role: "assistant",
            content: "ok",
            metadata: JSON.stringify({
              toolCalls: [{ toolCallId: "1", toolName: "t", args: "string args" }],
              toolResults: [{ toolCallId: "1", toolName: "t", result: "string result" }],
            }),
          },
        ] as any,
      });
      expect(result.isExceeded).toBe(true);
    });

    it("displays < 1% when total tokens > 0 but rounded percentage is 0", () => {
      const hugeModel: UserModelOption = {
        id: "huge",
        modelId: "huge",
        name: "Huge",
        providerName: "Cloud",
        contextWindow: 10_000_000,
        capVision: false,
        capTools: false,
        modelType: "chat",
        pricing: { inputRatePer1m: 0, outputRatePer1m: 0 },
      };
      const result = calculateContextUsage({
        selectedModel: hugeModel,
        input: "a", // 1 token
      });
      expect(result.displayPercentage).toBe("< 1%");
    });

    it("defaults the context window to 128K when no model is selected", () => {
      const result = calculateContextUsage({});

      // Asserts the `|| 128_000` fallback. A missing model and a zero context
      // window both land here, so pin the value, not just the call.
      expect(result.maxTokens).toBe(128_000);
    });

    it("defaults the context window to 128K when the model reports a zero window", () => {
      const zeroWindowModel: UserModelOption = {
        id: "zero",
        modelId: "zero",
        name: "Zero",
        providerName: "Local",
        contextWindow: 0,
        capVision: false,
        capTools: false,
        modelType: "chat",
        pricing: { inputRatePer1m: 0, outputRatePer1m: 0 },
      };

      const result = calculateContextUsage({ selectedModel: zeroWindowModel });

      // `||` treats 0 as absent, so the fallback wins here too.
      expect(result.maxTokens).toBe(128_000);
    });

    it("ignores metadata with no toolData when tallying tool result tokens", () => {
      const withToolData = calculateContextUsage({
        selectedModel: mockModel,
        thread: [
          {
            id: "m-1",
            role: "assistant",
            content: "",
            metadata: JSON.stringify({
              toolCalls: [{ toolCallId: "1", toolName: "t", args: { a: 1 } }],
              toolResults: [
                { toolCallId: "1", toolName: "t", result: { b: 2 } },
              ],
            }),
          },
        ] as any,
      });

      const withoutToolData = calculateContextUsage({
        selectedModel: mockModel,
        thread: [
          {
            id: "m-1",
            role: "assistant",
            content: "",
            // toolData is null here, so both `if` guards take their false arm.
            metadata: JSON.stringify({ reasoning: "just thinking" }),
          },
        ] as any,
      });

      expect(withoutToolData.breakdown.toolResults).toBe(0);
      expect(withoutToolData.breakdown.messages).toBeGreaterThan(0);
      expect(withToolData.breakdown.toolResults).toBeGreaterThan(0);
    });

    it("stringifies a non-string tool result when tallying tokens", () => {
      const withObjectResult = calculateContextUsage({
        selectedModel: mockModel,
        thread: [
          {
            id: "m-1",
            role: "assistant",
            content: "",
            metadata: JSON.stringify({
              toolCalls: [{ toolCallId: "1", toolName: "t", args: { a: 1 } }],
              toolResults: [
                { toolCallId: "1", toolName: "t", result: { b: 2 } },
              ],
            }),
          },
        ] as any,
      });

      const withStringResult = calculateContextUsage({
        selectedModel: mockModel,
        thread: [
          {
            id: "m-2",
            role: "assistant",
            content: "",
            metadata: JSON.stringify({
              toolCalls: [{ toolCallId: "1", toolName: "t", args: { a: 1 } }],
              toolResults: [
                { toolCallId: "1", toolName: "t", result: "xyz" },
              ],
            }),
          },
        ] as any,
      });

      // Both arms of `typeof tr.result === "string"` feed the same estimate
      // helper, so compare the two tallies: the object arm JSON.stringifies,
      // which yields a different character count than the raw string.
      const objectOnly =
        withObjectResult.breakdown.toolResults - withStringResult.breakdown.toolResults;
      expect(objectOnly).toBeGreaterThan(0);
    });

    it("includes compaction summary tokens when thread has a compaction checkpoint", () => {
      const result = calculateContextUsage({
        selectedModel: mockModel,
        thread: [
          {
            id: "cmp-1",
            role: "system",
            content: "Summary of earlier conversation turns",
            metadata: JSON.stringify({ compaction: { compactedCount: 2 } }),
          },
          {
            id: "u-1",
            role: "user",
            content: "Next question",
          },
        ] as any,
      });

      expect(result.breakdown.messages).toBeGreaterThan(0);
    });

    it("uses own-property lookup for LIGHTWEIGHT_TOOL_TOKEN_WEIGHTS so Object.prototype keys like toString fall back to 180", () => {
      const baseline = calculateContextUsage({
        selectedModel: mockModel,
        toolNames: [],
      });
      const result = calculateContextUsage({
        selectedModel: mockModel,
        toolNames: ["toString"],
      });

      expect(Number.isNaN(result.percentage)).toBe(false);
      expect(result.breakdown.toolDefinitions).toBe(
        baseline.breakdown.toolDefinitions + 180,
      );
    });

    it("does not throw when toolResults.result or toolCalls.args is undefined", () => {
      const result = calculateContextUsage({
        selectedModel: mockModel,
        thread: [
          {
            id: "m-undef",
            role: "assistant",
            content: "Done",
            metadata: JSON.stringify({
              toolCalls: [{ toolCallId: "tc-1", toolName: "some_tool" }],
              toolResults: [{ toolCallId: "tc-1", toolName: "some_tool" }],
            }),
          },
        ] as any,
      });

      expect(Number.isNaN(result.totalTokens)).toBe(false);
      expect(result.breakdown.toolResults).toBe(0);
    });

    it("excludes stale manage_artifact body fields from tool-call token estimates", () => {
      const largeBody = "x".repeat(4000);
      const result = calculateContextUsage({
        selectedModel: mockModel,
        thread: [
          {
            id: "m-art",
            role: "assistant",
            content: "Done",
            metadata: JSON.stringify({
              toolCalls: [
                {
                  toolCallId: "tc-art-1",
                  toolName: "manage_artifact",
                  args: { type: "markdown", title: "Spec", content: largeBody },
                },
                {
                  toolCallId: "tc-art-2",
                  toolName: "manage_artifact",
                  args: JSON.stringify({
                    type: "markdown",
                    title: "Draft",
                    content: largeBody,
                  }),
                },
                {
                  toolCallId: "tc-art-3",
                  toolName: "manage_artifact",
                  args: "{not-json",
                },
              ],
              toolResults: [],
            }),
          },
        ] as any,
      });

      expect(result.breakdown.toolResults).toBeLessThan(200);
    });

    it("includes interactive UI catalog prompt tokens when interactive_ui tool is enabled", () => {
      const baseline = calculateContextUsage({
        selectedModel: mockModel,
        toolNames: [],
      });
      const result = calculateContextUsage({
        selectedModel: mockModel,
        toolNames: ["interactive_ui"],
      });

      expect(result.breakdown.systemInstructions).toBeGreaterThan(
        baseline.breakdown.systemInstructions,
      );
    });
  });
});
