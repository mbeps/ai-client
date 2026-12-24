import { describe, expect, it } from "vitest";
import {
  buildInlineMentionTokens,
  splitTextByInlineMentions,
} from "@/lib/chat/inline-mentions";

describe("inline-mentions", () => {
  describe("buildInlineMentionTokens", () => {
    it("ignores empty and whitespace-only labels and preserves leading slashes", () => {
      const tokens = buildInlineMentionTokens({
        skills: [
          { id: "sk-empty", name: "   " },
          { id: "sk-slashed", name: "/already-slashed" },
        ],
        prompts: [
          { id: "p-empty", shortcut: "  ", title: "" },
          { id: "mcp-no-colons", isMcp: true },
        ],
        knowledgebases: [{ id: "kb-empty", name: "" }],
        assistant: { id: "a-empty", name: "   " },
      });

      expect(tokens.map((t) => t.token)).toEqual([
        "/already-slashed",
        "/mcp-no-colons",
        "/p-empty",
      ]);
    });

    it("deduplicates tokens case-insensitively and sorts longest first", () => {
      const tokens = buildInlineMentionTokens({
        skills: [
          { id: "sk-1", name: "writing-code" },
          { id: "sk-2", name: "Writing-Code" },
        ],
        prompts: [
          { id: "p-1", shortcut: "write" },
          { id: "p-2", title: "Fallback" },
          { id: "p-id-only" },
          { id: "mcp:s1:run", title: "run", isMcp: true },
          { id: "mcp:s1:alt", shortcut: "alt" },
          { id: "mcp:s1:raw" },
        ],
        knowledgebases: [{ id: "kb-1", name: "Project Docs" }],
        assistant: { id: "a-1", name: "Reviewer" },
      });

      expect(tokens.map((t) => t.token)).toEqual([
        "/writing-code",
        "/Project Docs",
        "/p-id-only",
        "/Fallback",
        "/Reviewer",
        "/write",
        "/run",
        "/alt",
        "/raw",
      ]);

      expect(tokens.find((t) => t.token === "/writing-code")?.href).toBe(
        "/settings/skills/sk-1",
      );
      expect(tokens.find((t) => t.token === "/write")?.href).toBe(
        "/settings/prompts/p-1",
      );
      expect(tokens.find((t) => t.token === "/run")?.href).toBeUndefined();
      expect(tokens.find((t) => t.token === "/Project Docs")?.href).toBe(
        "/knowledgebases/kb-1",
      );
      expect(tokens.find((t) => t.token === "/Reviewer")?.href).toBe(
        "/agents/a-1",
      );
    });

    it("omits assistant href when assistant id is absent", () => {
      const tokens = buildInlineMentionTokens({
        assistant: { name: "Helper" },
      });
      expect(tokens[0]).toEqual({
        token: "/Helper",
        href: undefined,
        kind: "assistant",
      });
    });

    it("includes attachment tokens with attachment kind", () => {
      const tokens = buildInlineMentionTokens({
        attachments: [{ id: "att-1", name: "report.pdf" }],
      });
      expect(tokens[0]).toEqual({
        token: "/report.pdf",
        kind: "attachment",
      });
    });
  });

  describe("splitTextByInlineMentions", () => {
    const tokens = buildInlineMentionTokens({
      skills: [{ id: "sk-1", name: "writing-code" }],
    });

    it("handles empty text and empty tokens", () => {
      expect(splitTextByInlineMentions("", tokens)).toEqual([]);
      expect(splitTextByInlineMentions("hello", [])).toEqual([
        { type: "text", value: "hello" },
      ]);
    });

    it("splits multiple occurrences of the same slash mention", () => {
      const segments = splitTextByInlineMentions(
        "/writing-code use the /writing-code skill.",
        tokens,
      );

      expect(segments).toEqual([
        { type: "mention", value: "/writing-code", mention: tokens[0] },
        { type: "text", value: " use the " },
        { type: "mention", value: "/writing-code", mention: tokens[0] },
        { type: "text", value: " skill." },
      ]);
    });

    it("does not match slash tokens inside URLs", () => {
      const url = "Check https://example.com/writing-code for details";
      expect(splitTextByInlineMentions(url, tokens)).toEqual([
        { type: "text", value: url },
      ]);
    });
  });
});
