import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSaveMemoryForUser } = vi.hoisted(() => ({
  mockSaveMemoryForUser: vi.fn(),
}));

vi.mock("@/lib/memory/save-memory-for-user", () => ({
  saveMemoryForUser: (...args: any[]) => mockSaveMemoryForUser(...args),
}));

import { INTERNAL_TOOL_IDS } from "@/config/tools";
import { registerMemoryTool } from "@/lib/chat/register-memory-tool";

describe("registerMemoryTool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty object if tool is gated out", () => {
    const tools = registerMemoryTool("user-1", ["other_tool"]);
    expect(tools).toEqual({});
  });

  it("registers save_memory tool when selectedTools is undefined or includes MANAGE_MEMORY or save_memory", () => {
    const toolsDefault = registerMemoryTool("user-1");
    expect(toolsDefault.save_memory).toBeDefined();

    const toolsSelected = registerMemoryTool("user-1", [
      INTERNAL_TOOL_IDS.MANAGE_MEMORY,
    ]);
    expect(toolsSelected.save_memory).toBeDefined();

    const toolsByName = registerMemoryTool("user-1", ["save_memory"]);
    expect(toolsByName.save_memory).toBeDefined();
  });

  it("executes save_memory and calls saveMemoryForUser with trimmed content", async () => {
    mockSaveMemoryForUser.mockResolvedValue({
      ok: true,
      value: {
        id: "mem-123",
        content: "User prefers bun",
      },
    });

    const tools = registerMemoryTool("user-1");
    const result = await tools.save_memory.execute({
      content: "   User prefers bun   ",
    });

    expect(mockSaveMemoryForUser).toHaveBeenCalledWith(
      "user-1",
      "User prefers bun",
      null,
    );
    expect(result.success).toBe(true);
    expect(result.message).toContain('Global memory saved: "User prefers bun"');
  });

  it("defaults save_memory to project scope inside a project chat and honors explicit global scope", async () => {
    mockSaveMemoryForUser
      .mockResolvedValueOnce({
        ok: true,
        value: { id: "mem-p1", content: "Uses Drizzle" },
      })
      .mockResolvedValueOnce({
        ok: true,
        value: { id: "mem-g1", content: "Prefers concise replies" },
      });

    const tools = registerMemoryTool("user-1", undefined, "proj-1");

    const projectResult = await tools.save_memory.execute({
      content: "Uses Drizzle",
    });
    expect(mockSaveMemoryForUser).toHaveBeenNthCalledWith(
      1,
      "user-1",
      "Uses Drizzle",
      "proj-1",
    );
    expect(projectResult.message).toBe('Project memory saved: "Uses Drizzle".');

    const globalResult = await tools.save_memory.execute({
      content: "Prefers concise replies",
      scope: "global",
    });
    expect(mockSaveMemoryForUser).toHaveBeenNthCalledWith(
      2,
      "user-1",
      "Prefers concise replies",
      null,
    );
    expect(globalResult.message).toBe(
      'Global memory saved: "Prefers concise replies".',
    );
  });

  it("ignores scope: 'project' when outside a project chat", async () => {
    mockSaveMemoryForUser.mockResolvedValueOnce({
      ok: true,
      value: { id: "mem-g2", content: "Global only" },
    });

    const tools = registerMemoryTool("user-1", undefined, null);
    const res = await tools.save_memory.execute({
      content: "Global only",
      scope: "project",
    });

    expect(mockSaveMemoryForUser).toHaveBeenCalledWith(
      "user-1",
      "Global only",
      null,
    );
    expect(res.message).toBe('Global memory saved: "Global only".');
  });

  it("handles empty content defensively", async () => {
    const tools = registerMemoryTool("user-1");
    const result = await tools.save_memory.execute({
      content: "   ",
    });

    expect(result.success).toBe(false);
    expect(mockSaveMemoryForUser).not.toHaveBeenCalled();

    const resultEmpty = await tools.save_memory.execute({
      content: "",
    });
    expect(resultEmpty.success).toBe(false);
  });

  it("returns error when saveMemoryForUser returns ok: false", async () => {
    mockSaveMemoryForUser.mockResolvedValue({
      ok: false,
      error: { code: "FORBIDDEN", message: "Memory is disabled for this user" },
    });

    const tools = registerMemoryTool("user-1");
    const result = await tools.save_memory.execute({
      content: "Valid preference",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("Memory is disabled for this user");
  });

  it("catches Error thrown by saveMemoryForUser and returns error message", async () => {
    mockSaveMemoryForUser.mockRejectedValue(new Error("Database disconnected"));

    const tools = registerMemoryTool("user-1");
    const result = await tools.save_memory.execute({
      content: "Valid preference",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("Database disconnected");
  });

  it("catches non-Error thrown by saveMemoryForUser and returns fallback error message", async () => {
    mockSaveMemoryForUser.mockRejectedValue("String exception");

    const tools = registerMemoryTool("user-1");
    const result = await tools.save_memory.execute({
      content: "Valid preference",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("Failed to save memory.");
  });
});
