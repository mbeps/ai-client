import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockFrom, mockWhere, mockLimit } = vi.hoisted(() => {
  const mockLimit = vi.fn();
  const mockWhere = vi.fn(() => ({ limit: mockLimit }));
  const mockFrom = vi.fn(() => ({ where: mockWhere }));
  const mockSelect = vi.fn(() => ({ from: mockFrom }));
  return { mockSelect, mockFrom, mockWhere, mockLimit };
});

vi.mock("@/drizzle/db", () => ({
  db: { select: mockSelect },
}));

import { findOwnedChat } from "@/lib/chat/find-owned-chat";

describe("findOwnedChat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLimit.mockResolvedValue([]);
  });

  it("returns { id } when chat exists and is owned by userId", async () => {
    mockLimit.mockResolvedValueOnce([{ id: "chat-1" }]);

    const result = await findOwnedChat("chat-1", "user-1");

    expect(result).toEqual({ id: "chat-1" });
    expect(mockSelect).toHaveBeenCalledTimes(1);
    expect(mockLimit).toHaveBeenCalledWith(1);
  });

  it("returns null when chat does not exist or is not owned by userId", async () => {
    mockLimit.mockResolvedValueOnce([]);

    const result = await findOwnedChat("chat-missing", "user-1");

    expect(result).toBeNull();
    expect(mockSelect).toHaveBeenCalledTimes(1);
  });
});
