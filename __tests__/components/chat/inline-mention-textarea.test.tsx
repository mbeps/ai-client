import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InlineMentionTextarea } from "@/components/chat/input/inline-mention-textarea";
import { buildInlineMentionTokens } from "@/lib/chat/inline-mentions";

describe("InlineMentionTextarea", () => {
  const tokens = buildInlineMentionTokens({
    skills: [{ id: "sk-1", name: "writing-code" }],
    prompts: [{ id: "mcp:srv:run", title: "run", isMcp: true }],
  });

  it("renders plain textarea without overlay when no mentions match", () => {
    render(
      <InlineMentionTextarea
        value="Hello world"
        mentionTokens={tokens}
        onChange={vi.fn()}
        aria-label="Chat message"
      />,
    );

    expect(screen.getByRole("textbox")).toHaveValue("Hello world");
    expect(
      screen.queryByTestId("inline-mention-overlay"),
    ).not.toBeInTheDocument();
  });

  it("renders clickable inline links for repeated mentions and non-link pills for MCP prompts", () => {
    const onScroll = vi.fn();
    render(
      <InlineMentionTextarea
        value={"/writing-code use /writing-code and /run\n"}
        mentionTokens={tokens}
        onChange={vi.fn()}
        onScroll={onScroll}
        aria-label="Chat message"
      />,
    );

    const overlay = screen.getByTestId("inline-mention-overlay");
    expect(overlay).toHaveAttribute("aria-hidden", "true");
    const links = screen.getAllByRole("link", {
      name: "/writing-code",
      hidden: true,
    });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute("href", "/settings/skills/sk-1");
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(overlay).toHaveTextContent("/run");

    const textarea = screen.getByRole("textbox");
    Object.defineProperty(textarea, "scrollTop", { value: 24, writable: true });
    Object.defineProperty(textarea, "scrollLeft", { value: 8, writable: true });
    fireEvent.scroll(textarea);

    expect(onScroll).toHaveBeenCalledTimes(1);
    expect(overlay.scrollTop).toBe(24);
    expect(overlay.scrollLeft).toBe(8);
  });
});
