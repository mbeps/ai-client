import { describe, expect, it } from "vitest";
import {
  buildInlineMentionTokens,
  formatMentionInsertText,
  splitTextByInlineMentions,
} from "@/lib/chat/inline-mentions";

describe("inline-mentions", () => {
  describe("formatMentionInsertText", () => {
    it("returns null for action items", () => {
      expect(
        formatMentionInsertText({
          id: "action:compact",
          name: "compact",
          title: "Compact",
          description: "Compact",
          isAction: true,
          isMcp: false,
        }),
      ).toBeNull();
    });

    it("formats skill, local prompt, mcp prompt, assistant, and kb items", () => {
      expect(
        formatMentionInsertText({
          id: "s1",
          name: "writing-code",
          displayName: "Writing Code",
          isSkill: true,
          isMcp: false,
        } as any),
      ).toBe("/writing-code");

      expect(
        formatMentionInsertText({
          id: "p1",
          title: "Summarize",
          shortcut: "/sum",
          isMcp: false,
          isSkill: false,
        } as any),
      ).toBe("/sum");

      expect(
        formatMentionInsertText({
          id: "p2",
          title: "Summarize",
          shortcut: "",
          isMcp: false,
          isSkill: false,
        } as any),
      ).toBe("/Summarize");

      expect(
        formatMentionInsertText({
          id: "mcp:srv:greet",
          name: "greet",
          title: "greet",
          shortcut: "greet",
          sourceServer: "srv",
          isMcp: true,
          isSkill: false,
        } as any),
      ).toBe("/greet");

      expect(
        formatMentionInsertText({
          id: "a1",
          name: "Code Reviewer",
          isMcp: false,
          isSkill: false,
        } as any),
      ).toBe("/Code Reviewer");

      expect(
        formatMentionInsertText({
          id: "kb1",
          name: "Docs",
          documentCount: 1,
          indexStatus: "ready",
          isMcp: false,
          isSkill: false,
        } as any),
      ).toBe("/Docs");

      expect(formatMentionInsertText({ id: "unknown" } as any)).toBeNull();
    });
  });

  describe("buildInlineMentionTokens", () => {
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
        "/mcp:s1:raw",
        "/p-id-only",
        "/Fallback",
        "/Reviewer",
        "/write",
        "/run",
        "/alt",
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
