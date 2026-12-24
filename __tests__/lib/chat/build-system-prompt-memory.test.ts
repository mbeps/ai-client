import { describe, expect, it } from "vitest";
import {
  MAX_MEMORY_PROMPT_CHARS,
  buildSystemPrompt,
  formatProjectMemoriesSection,
  formatUserMemoriesSection,
} from "@/lib/chat/build-system-prompt";

describe("buildSystemPrompt Memory Integration", () => {
  it("injects user memories section into system prompt when provided", () => {
    const prompt = buildSystemPrompt(null, null, null, false, {
      userMemories: [
        "User prefers TypeScript over JavaScript",
        "Keep responses concise and direct",
      ],
    });

    expect(prompt).toContain("## User Memory");
    expect(prompt).toContain("<user_memories>");
    expect(prompt).toContain("</user_memories>");
    expect(prompt).toContain("- User prefers TypeScript over JavaScript");
    expect(prompt).toContain("- Keep responses concise and direct");
    expect(prompt).not.toContain("save_memory");
  });

  it("includes save_memory directive only when canSaveMemory is true", () => {
    const withSave = buildSystemPrompt(null, null, null, false, {
      userMemories: ["User likes dark mode"],
      canSaveMemory: true,
    });
    expect(withSave).toContain("save_memory");

    const withoutSave = buildSystemPrompt(null, null, null, false, {
      userMemories: ["User likes dark mode"],
      canSaveMemory: false,
    });
    expect(withoutSave).not.toContain("save_memory");
  });

  it("omits memory section when userMemories is empty or undefined", () => {
    const promptEmpty = buildSystemPrompt(null, null, null, false, {
      userMemories: [],
    });
    expect(promptEmpty).not.toContain("## User Memory");

    const promptUndefined = buildSystemPrompt(null, null, null, false, {});
    expect(promptUndefined).not.toContain("## User Memory");
  });

  it("caps formatted user memories at MAX_MEMORY_PROMPT_CHARS (8000) while preserving framing and escaping", () => {
    expect(MAX_MEMORY_PROMPT_CHARS).toBe(8_000);

    const memories = Array.from({ length: 10 }, (_, i) => {
      const prefix = `M${i} <tag> `;
      return `${prefix}${"x".repeat(1_000 - prefix.length)}`;
    });

    const section = formatUserMemoriesSection(memories);
    expect(section).toContain("<user_memories>");
    expect(section).toContain("</user_memories>");
    expect(section).toContain("- M0 &lt;tag&gt; ");
    expect(section).not.toContain("M9");

    const innerMatch = section.match(
      /<user_memories>\n([\s\S]*?)\n<\/user_memories>/,
    );
    expect(innerMatch).not.toBeNull();
    expect(innerMatch![1].length).toBeLessThanOrEqual(MAX_MEMORY_PROMPT_CHARS);
  });

  it("truncates a single oversized memory to MAX_MEMORY_PROMPT_CHARS instead of emitting empty block", () => {
    const hugeMemory = "z".repeat(9_000);
    const section = formatUserMemoriesSection([hugeMemory]);

    const innerMatch = section.match(
      /<user_memories>\n([\s\S]*?)\n<\/user_memories>/,
    );
    expect(innerMatch).not.toBeNull();
    expect(innerMatch![1].length).toBe(MAX_MEMORY_PROMPT_CHARS);
    expect(innerMatch![1].startsWith("- z")).toBe(true);
  });

  it("formats and injects project memories separately from global memories", () => {
    const prompt = buildSystemPrompt(null, null, null, false, {
      userMemories: ["Global preference"],
      projectMemories: ["Project uses Drizzle <orm>"],
      canSaveMemory: true,
      isInProject: true,
    });

    expect(prompt).toContain("## User Memory");
    expect(prompt).toContain("<user_memories>");
    expect(prompt).toContain("- Global preference");
    expect(prompt).toContain("## Project Memory");
    expect(prompt).toContain("<project_memories>");
    expect(prompt).toContain("- Project uses Drizzle &lt;orm&gt;");
    expect(prompt).toContain('scope: "project"');
    expect(prompt).toContain('scope: "global"');
    expect(prompt.match(/save_memory/g)?.length).toBe(1);
  });

  it("omits project memory section when projectMemories is empty or undefined", () => {
    const section = formatProjectMemoriesSection(["Fact A"], false);
    expect(section).toContain("<project_memories>");
    expect(section).not.toContain("save_memory");

    const prompt = buildSystemPrompt(null, null, null, false, {
      userMemories: ["Global only"],
      projectMemories: [],
      canSaveMemory: true,
      isInProject: true,
    });
    expect(prompt).not.toContain("## Project Memory");
    expect(prompt).toContain('scope: "project"');
    expect(prompt).toContain('scope: "global"');
  });
});

