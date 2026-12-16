import { describe, expect, it } from "vitest";
import { PROMPTS } from "@/config/prompts";

describe("config/prompts", () => {
  it("formats compaction context and optional previous summaries", () => {
    expect(PROMPTS.SYSTEM.COMPACTION_SUMMARY_CONTEXT("Earlier choice")).toContain("Earlier choice");
    expect(PROMPTS.COMPACTION.PROMPT("turns")).not.toContain("Previous Summary");
    expect(PROMPTS.COMPACTION.PROMPT("turns", "  ")).not.toContain("Previous Summary");
    expect(PROMPTS.COMPACTION.PROMPT("turns", "  prior  ")).toContain("## Previous Summary\nprior\n\n## Conversation Turns to Compact\nturns");
  });

  it("omits empty image notes and preserves non-empty notes", () => {
    expect(PROMPTS.WORKFLOWS.TRANSLATE("English", "French", "  ", true)).not.toContain("Additional user notes:");
    expect(PROMPTS.WORKFLOWS.TRANSLATE("English", "French", "  context  ", true)).toContain("Additional user notes:\ncontext");
  });
  it("defines system, tools, schema, and UI constants", () => {
    expect(PROMPTS.SYSTEM.KNOWLEDGE_BASE_TOOL_INSTRUCTION).toContain("knowledge base");
    expect(PROMPTS.TOOLS.MANAGE_ARTIFACT.DEFAULT_TITLE).toBe("Generated Artifact");
    expect(PROMPTS.TOOLS.SEARCH_KNOWLEDGE_BASE.DESCRIPTION).toContain("semantic search");
    expect(PROMPTS.SCHEMA.MANAGE_ARTIFACT.TYPE_DESCRIPTION).toContain("markdown");
    expect(PROMPTS.COMPOSITION.SLASH_PROMPT_SEPARATOR).toBe("\n\n");
    expect(PROMPTS.UI.EXAMPLES.ASSISTANT_SYSTEM_PROMPT_PLACEHOLDER_CREATE).toBeDefined();
  });

  it("WORKFLOWS.TRANSLATE generates prompt without image", () => {
    const prompt = PROMPTS.WORKFLOWS.TRANSLATE(
      "English",
      "Spanish",
      "Hello world",
      false,
    );
    expect(prompt).toContain("Translate the following text from English to Spanish.");
    expect(prompt).toContain("Hello world");
    expect(prompt).not.toContain("OCR:");
  });

  it("WORKFLOWS.TRANSLATE generates prompt with image", () => {
    const prompt = PROMPTS.WORKFLOWS.TRANSLATE(
      "English",
      "Spanish",
      "Sample text",
      true,
    );
    expect(prompt).toContain("OCR: Accurately identify and extract all text from the image.");
    expect(prompt).toContain("Translate: Translate the extracted text from English to Spanish.");
  });
});

