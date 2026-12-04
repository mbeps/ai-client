import { describe, expect, it } from "vitest";
import {
  approvalDecisionSchema,
  approvalModeSchema,
  chatRequestSchema,
  createChatSchema,
  manageArtifactSchema,
  messageMetadataSchema,
  moveChatSchema,
  persistMessageSchema,
  renameChatSchema,
  searchKnowledgeBaseSchema,
} from "@/schemas/chat/chat";

const VALID_UUID = "550e8400-e29b-41d4-a716-446655440000";

// ---------------------------------------------------------------------------
// persistMessageSchema
// ---------------------------------------------------------------------------
describe("persistMessageSchema", () => {
  it("accepts valid user message", () => {
    const result = persistMessageSchema.safeParse({
      id: VALID_UUID,
      role: "user",
      content: "Hello!",
      parentId: null,
    });
    expect(result.success).toBe(true);
  });

  it("accepts assistant role", () => {
    const result = persistMessageSchema.safeParse({
      id: VALID_UUID,
      role: "assistant",
      content: "Hi there!",
      parentId: VALID_UUID,
    });
    expect(result.success).toBe(true);
  });

  it("accepts system role", () => {
    const result = persistMessageSchema.safeParse({
      id: VALID_UUID,
      role: "system",
      content: "You are helpful.",
      parentId: null,
    });
    expect(result.success).toBe(true);
  });

  it("rejects non-UUID id", () => {
    const result = persistMessageSchema.safeParse({
      id: "not-a-uuid",
      role: "user",
      content: "Hello",
      parentId: null,
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty content", () => {
    const result = persistMessageSchema.safeParse({
      id: VALID_UUID,
      role: "user",
      content: "",
      parentId: null,
    });
    expect(result.success).toBe(false);
  });

  it("accepts empty user content when metadata.hasAttachments is true", () => {
    const result = persistMessageSchema.safeParse({
      id: VALID_UUID,
      role: "user",
      content: "",
      parentId: null,
      metadata: JSON.stringify({ hasAttachments: true }),
    });
    expect(result.success).toBe(true);
  });

  it("rejects empty user content when metadata is invalid JSON", () => {
    const result = persistMessageSchema.safeParse({
      id: VALID_UUID,
      role: "user",
      content: "",
      parentId: null,
      metadata: "{bad json",
    });
    expect(result.success).toBe(false);
  });

  it("rejects invalid role", () => {
    const result = persistMessageSchema.safeParse({
      id: VALID_UUID,
      role: "admin",
      content: "Hi",
      parentId: null,
    });
    expect(result.success).toBe(false);
  });

  it("rejects non-UUID parentId", () => {
    const result = persistMessageSchema.safeParse({
      id: VALID_UUID,
      role: "user",
      content: "Hi",
      parentId: "bad-id",
    });
    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// createChatSchema
// ---------------------------------------------------------------------------
describe("createChatSchema", () => {
  it("accepts empty object — all optional", () => {
    const result = createChatSchema.safeParse({});
    expect(result.success).toBe(true);
  });

  it("accepts title with projectId and assistantId", () => {
    const result = createChatSchema.safeParse({
      title: "My Chat",
      projectId: VALID_UUID,
      assistantId: VALID_UUID,
    });
    expect(result.success).toBe(true);
  });

  it("accepts null projectId and null assistantId", () => {
    const result = createChatSchema.safeParse({
      projectId: null,
      assistantId: null,
    });
    expect(result.success).toBe(true);
  });

  it("rejects empty title string", () => {
    const result = createChatSchema.safeParse({ title: "" });
    expect(result.success).toBe(false);
  });

  it("rejects title longer than 255 characters", () => {
    const result = createChatSchema.safeParse({ title: "t".repeat(256) });
    expect(result.success).toBe(false);
  });

  it("rejects non-UUID projectId", () => {
    const result = createChatSchema.safeParse({ projectId: "bad" });
    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// renameChatSchema
// ---------------------------------------------------------------------------
describe("renameChatSchema", () => {
  it("accepts valid title", () => {
    const result = renameChatSchema.safeParse({ title: "New Title" });
    expect(result.success).toBe(true);
  });

  it("rejects empty title", () => {
    const result = renameChatSchema.safeParse({ title: "" });
    expect(result.success).toBe(false);
  });

  it("rejects title longer than 255 characters", () => {
    const result = renameChatSchema.safeParse({ title: "t".repeat(256) });
    expect(result.success).toBe(false);
  });

  it("rejects missing title field", () => {
    const result = renameChatSchema.safeParse({});
    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// moveChatSchema
// ---------------------------------------------------------------------------
describe("moveChatSchema", () => {
  it("accepts valid UUID projectId", () => {
    const result = moveChatSchema.safeParse({ projectId: VALID_UUID });
    expect(result.success).toBe(true);
  });

  it("accepts null projectId (unbinding)", () => {
    const result = moveChatSchema.safeParse({ projectId: null });
    expect(result.success).toBe(true);
  });

  it("rejects non-UUID projectId", () => {
    const result = moveChatSchema.safeParse({ projectId: "not-a-uuid" });
    expect(result.success).toBe(false);
  });

  it("rejects missing projectId", () => {
    const result = moveChatSchema.safeParse({});
    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// messageMetadataSchema
// ---------------------------------------------------------------------------
describe("messageMetadataSchema", () => {
  it("accepts empty object — all optional", () => {
    const result = messageMetadataSchema.safeParse({});
    expect(result.success).toBe(true);
  });

  it("accepts full valid metadata", () => {
    const result = messageMetadataSchema.safeParse({
      toolCalls: [
        { toolCallId: "id1", toolName: "search", args: { q: "test" } },
      ],
      toolResults: [
        { toolCallId: "id1", toolName: "search", result: { data: [] } },
      ],
      reasoning: "I thought about this.",
      model: "gpt-4",
    });
    expect(result.success).toBe(true);
  });

  it("accepts toolCalls with unknown args", () => {
    const result = messageMetadataSchema.safeParse({
      toolCalls: [{ toolCallId: "x", toolName: "calc", args: 42 }],
    });
    expect(result.success).toBe(true);
  });

  it("rejects toolCalls missing toolCallId", () => {
    const result = messageMetadataSchema.safeParse({
      toolCalls: [{ toolName: "search", args: {} }],
    });
    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// chatRequestSchema (Phase 4A — thread loaded server-side, no messages field)
// ---------------------------------------------------------------------------
describe("chatRequestSchema", () => {
  it("accepts minimal request with chatId and userMessageId only", () => {
    const result = chatRequestSchema.safeParse({
      chatId: VALID_UUID,
      userMessageId: VALID_UUID,
    });
    expect(result.success).toBe(true);
  });

  it("rejects missing userMessageId (now required)", () => {
    const result = chatRequestSchema.safeParse({ chatId: VALID_UUID });
    expect(result.success).toBe(false);
  });

  it("rejects payloads containing a messages field (strict object)", () => {
    const result = chatRequestSchema.safeParse({
      chatId: VALID_UUID,
      userMessageId: VALID_UUID,
      messages: [{ role: "user", content: "Hi" }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects unknown top-level fields", () => {
    const result = chatRequestSchema.safeParse({
      chatId: VALID_UUID,
      userMessageId: VALID_UUID,
      history: [{ role: "user", content: "Hi" }],
    });
    expect(result.success).toBe(false);
  });

  it("accepts full valid request", () => {
    const result = chatRequestSchema.safeParse({
      chatId: VALID_UUID,
      userMessageId: VALID_UUID,
      model: "gpt-4",
      selectedServerIds: ["server-1"],
      selectedTools: ["search"],
      selectedAssistantId: VALID_UUID,
      selectedSkillIds: ["skill-1"],
      selectedKbIds: [VALID_UUID],
    });
    expect(result.success).toBe(true);
  });

  it("rejects selectedPromptId and selectedPromptIds (now expanded client-side)", () => {
    const resultWithPromptId = chatRequestSchema.safeParse({
      chatId: VALID_UUID,
      userMessageId: VALID_UUID,
      selectedPromptId: VALID_UUID,
    });
    expect(resultWithPromptId.success).toBe(false);

    const resultWithPromptIds = chatRequestSchema.safeParse({
      chatId: VALID_UUID,
      userMessageId: VALID_UUID,
      selectedPromptIds: [VALID_UUID],
    });
    expect(resultWithPromptIds.success).toBe(false);
  });

  it("rejects non-UUID chatId", () => {
    const result = chatRequestSchema.safeParse({
      chatId: "not-a-uuid",
      userMessageId: VALID_UUID,
    });
    expect(result.success).toBe(false);
  });

  it("rejects non-UUID userMessageId", () => {
    const result = chatRequestSchema.safeParse({
      chatId: VALID_UUID,
      userMessageId: "not-a-uuid",
    });
    expect(result.success).toBe(false);
  });

  it("accepts model up to 255 characters and rejects model longer than 255 characters (DB-19)", () => {
    expect(
      chatRequestSchema.safeParse({
        chatId: VALID_UUID,
        userMessageId: VALID_UUID,
        model: "m".repeat(255),
        subagentModelId: "s".repeat(255),
      }).success,
    ).toBe(true);

    expect(
      chatRequestSchema.safeParse({
        chatId: VALID_UUID,
        userMessageId: VALID_UUID,
        model: "m".repeat(256),
      }).success,
    ).toBe(false);

    expect(
      chatRequestSchema.safeParse({
        chatId: VALID_UUID,
        userMessageId: VALID_UUID,
        subagentModelId: "s".repeat(256),
      }).success,
    ).toBe(false);
  });

  it("rejects more than 20 selectedServerIds", () => {
    const result = chatRequestSchema.safeParse({
      chatId: VALID_UUID,
      userMessageId: VALID_UUID,
      selectedServerIds: Array.from({ length: 21 }, (_, i) => `s${i}`),
    });
    expect(result.success).toBe(false);
  });

  it("rejects more than 100 selectedTools", () => {
    const result = chatRequestSchema.safeParse({
      chatId: VALID_UUID,
      userMessageId: VALID_UUID,
      selectedTools: Array.from({ length: 101 }, (_, i) => `t${i}`),
    });
    expect(result.success).toBe(false);
  });

  it("rejects more than 5 selectedKbIds", () => {
    const result = chatRequestSchema.safeParse({
      chatId: VALID_UUID,
      userMessageId: VALID_UUID,
      selectedKbIds: Array.from({ length: 6 }, () => VALID_UUID),
    });
    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// manageArtifactSchema
// ---------------------------------------------------------------------------
describe("manageArtifactSchema", () => {
  const validArtifact = {
    type: "markdown",
    title: "Test Artifact",
    content: "# Content",
  };

  it("accepts flat artifact object", () => {
    const res = manageArtifactSchema.safeParse(validArtifact);
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.title).toBe("Test Artifact");
    }
  });

  it("accepts nested artifact key structure", () => {
    const res = manageArtifactSchema.safeParse({ artifact: validArtifact });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.title).toBe("Test Artifact");
    }
  });

  it("accepts valid JSON string", () => {
    const res = manageArtifactSchema.safeParse(JSON.stringify(validArtifact));
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.title).toBe("Test Artifact");
    }
  });

  it("rejects invalid JSON string", () => {
    const res = manageArtifactSchema.safeParse("not-a-valid-json{");
    expect(res.success).toBe(false);
  });

  it("rejects non-object parsed JSON string", () => {
    const res = manageArtifactSchema.safeParse(JSON.stringify("string value"));
    expect(res.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// searchKnowledgeBaseSchema
// ---------------------------------------------------------------------------
describe("searchKnowledgeBaseSchema", () => {
  it("accepts flat query object", () => {
    const res = searchKnowledgeBaseSchema.safeParse({ query: "company policy" });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.query).toBe("company policy");
    }
  });

  it("accepts nested search_knowledge_base wrapper", () => {
    const res = searchKnowledgeBaseSchema.safeParse({
      search_knowledge_base: { query: "pricing guide" },
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.query).toBe("pricing guide");
    }
  });

  it("accepts valid JSON string", () => {
    const res = searchKnowledgeBaseSchema.safeParse(
      JSON.stringify({ query: "architecture" }),
    );
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.query).toBe("architecture");
    }
  });

  it("rejects invalid JSON string", () => {
    const res = searchKnowledgeBaseSchema.safeParse("not valid json{");
    expect(res.success).toBe(false);
  });

  it("rejects non-object parsed JSON string", () => {
    const res = searchKnowledgeBaseSchema.safeParse(JSON.stringify("plain string"));
    expect(res.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// approvalModeSchema & approvalDecisionSchema
// ---------------------------------------------------------------------------
describe("approvalModeSchema", () => {
  it("accepts 'ask' and 'auto'", () => {
    expect(approvalModeSchema.safeParse("ask").success).toBe(true);
    expect(approvalModeSchema.safeParse("auto").success).toBe(true);
  });

  it("rejects invalid modes", () => {
    expect(approvalModeSchema.safeParse("always").success).toBe(false);
    expect(approvalModeSchema.safeParse("").success).toBe(false);
  });
});

describe("approvalDecisionSchema", () => {
  it("accepts valid decision", () => {
    const res = approvalDecisionSchema.safeParse({
      approvalId: "app-1",
      approved: true,
    });
    expect(res.success).toBe(true);
  });

  it("rejects empty or oversized approvalId and extra fields", () => {
    expect(
      approvalDecisionSchema.safeParse({ approvalId: "", approved: true }).success,
    ).toBe(false);
    expect(
      approvalDecisionSchema.safeParse({
        approvalId: "a".repeat(101),
        approved: false,
      }).success,
    ).toBe(false);
    expect(
      approvalDecisionSchema.safeParse({
        approvalId: "app-1",
        approved: true,
        extra: "nope",
      }).success,
    ).toBe(false);
  });
});

describe("approvalMode in chatRequestSchema and messageMetadataSchema", () => {
  it("accepts optional approvalMode in chatRequestSchema", () => {
    const res = chatRequestSchema.safeParse({
      chatId: VALID_UUID,
      userMessageId: VALID_UUID,
      approvalMode: "auto",
    });
    expect(res.success).toBe(true);
  });

  it("rejects invalid approvalMode in chatRequestSchema", () => {
    const res = chatRequestSchema.safeParse({
      chatId: VALID_UUID,
      userMessageId: VALID_UUID,
      approvalMode: "deny",
    });
    expect(res.success).toBe(false);
  });

  it("accepts optional approvalMode in messageMetadataSchema", () => {
    expect(
      messageMetadataSchema.safeParse({ approvalMode: "ask" }).success,
    ).toBe(true);
    expect(
      messageMetadataSchema.safeParse({ approvalMode: "invalid" }).success,
    ).toBe(false);
  });
});
