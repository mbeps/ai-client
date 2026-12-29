import { describe, expect, it, vi } from "vitest";
import { resolveMcpPrompt } from "@/lib/chat/resolve-mcp-prompt";

const getMcpPromptMock = vi.hoisted(() => vi.fn());
vi.mock("@/actions/mcp/get-mcp-prompt", () => ({
  getMcpPrompt: getMcpPromptMock,
}));

describe("resolveMcpPrompt", () => {
  it("concatenates prompt messages with different content shapes", async () => {
    getMcpPromptMock.mockResolvedValue({ ok: true, value: {
      messages: [
        { content: "Hello prompt" },
        { content: { type: "text", text: "Text content" } },
        { content: { type: "text" } },
        { content: { text: "Alt text content" } },
        { content: { type: "image" } }, // fallback to ""
      ],
    } });

    const result = await resolveMcpPrompt("srv-1", "prompt-1");
    expect(result).toEqual({ ok: true, value: "Hello prompt\n\nText content\n\n\n\nAlt text content\n\n" });
  });

  it("handles ok: true Result envelope", async () => {
    getMcpPromptMock.mockResolvedValue({
      ok: true,
      value: {
        messages: [{ content: "Wrapped in Result" }],
      },
    });

    const result = await resolveMcpPrompt("srv-1", "prompt-1");
    expect(result).toEqual({ ok: true, value: "Wrapped in Result" });
  });

  it("propagates resolved failures independently of transport rejection", async () => {
    const failure = { ok: false, error: { code: "NOT_FOUND", message: "Prompt not found" } };
    getMcpPromptMock.mockResolvedValueOnce(failure);
    await expect(resolveMcpPrompt("srv-1", "prompt-1")).resolves.toEqual(failure);
    getMcpPromptMock.mockRejectedValueOnce(new Error("Network error"));
    await expect(resolveMcpPrompt("srv-1", "prompt-1")).rejects.toThrow("Network error");
  });

  it("returns empty string when promptData has no messages or is null", async () => {
    getMcpPromptMock.mockResolvedValue({ ok: true, value: null });
    expect(await resolveMcpPrompt("srv-1", "prompt-1")).toEqual({ ok: true, value: "" });

    getMcpPromptMock.mockResolvedValue({ ok: true, value: {} });
    expect(await resolveMcpPrompt("srv-1", "prompt-1")).toEqual({ ok: true, value: "" });
  });
});
