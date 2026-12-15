import { describe, expect, it, vi } from "vitest";
import { resolveMcpPrompt } from "@/lib/chat/resolve-mcp-prompt";

const getMcpPromptMock = vi.hoisted(() => vi.fn());
vi.mock("@/actions/mcp/get-mcp-prompt", () => ({
  getMcpPrompt: getMcpPromptMock,
}));

describe("resolveMcpPrompt", () => {
  it("concatenates prompt messages with different content shapes", async () => {
    getMcpPromptMock.mockResolvedValue({
      messages: [
        { content: "Hello prompt" },
        { content: { type: "text", text: "Text content" } },
        { content: { type: "text" } },
        { content: { text: "Alt text content" } },
        { content: { type: "image" } }, // fallback to ""
      ],
    });

    const result = await resolveMcpPrompt("srv-1", "prompt-1");
    expect(result).toBe("Hello prompt\n\nText content\n\n\n\nAlt text content\n\n");
  });

  it("handles ok: true Result envelope", async () => {
    getMcpPromptMock.mockResolvedValue({
      ok: true,
      value: {
        messages: [{ content: "Wrapped in Result" }],
      },
    });

    const result = await resolveMcpPrompt("srv-1", "prompt-1");
    expect(result).toBe("Wrapped in Result");
  });

  it("throws error when getMcpPrompt returns ok: false", async () => {
    getMcpPromptMock.mockResolvedValue({
      ok: false,
      error: { code: "NOT_FOUND", message: "Prompt not found" },
    });

    await expect(resolveMcpPrompt("srv-1", "prompt-1")).rejects.toThrow(
      "Prompt not found",
    );

    getMcpPromptMock.mockResolvedValue({
      ok: false,
      error: { code: "INTERNAL", message: "" },
    });

    await expect(resolveMcpPrompt("srv-1", "prompt-1")).rejects.toThrow(
      'Failed to load MCP prompt "prompt-1"',
    );
  });

  it("returns empty string when promptData has no messages or is null", async () => {
    getMcpPromptMock.mockResolvedValue(null);
    expect(await resolveMcpPrompt("srv-1", "prompt-1")).toBe("");

    getMcpPromptMock.mockResolvedValue({});
    expect(await resolveMcpPrompt("srv-1", "prompt-1")).toBe("");
  });
});
