import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockFrom, mockInnerJoin, mockWhere, mockLimit } =
  vi.hoisted(() => {
    const mockLimit = vi.fn();
    const mockWhere = vi.fn(() => ({ limit: mockLimit }));
    const mockInnerJoin = vi.fn(() => ({ where: mockWhere }));
    const mockFrom = vi.fn(() => ({ innerJoin: mockInnerJoin }));
    const mockSelect = vi.fn(() => ({ from: mockFrom }));
    return { mockSelect, mockFrom, mockInnerJoin, mockWhere, mockLimit };
  });

vi.mock("@/drizzle/db", () => ({
  db: { select: mockSelect },
}));

import { findOwnedEnabledModel } from "@/lib/providers/find-owned-enabled-model";

describe("findOwnedEnabledModel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLimit.mockResolvedValue([]);
  });

  it("returns { id } when model and provider are owned, enabled, and match types", async () => {
    mockLimit.mockResolvedValueOnce([{ id: "model-uuid-1" }]);

    const result = await findOwnedEnabledModel("user-1", "model-uuid-1", [
      "chat",
      "both",
    ]);

    expect(result).toEqual({ id: "model-uuid-1" });
    expect(mockSelect).toHaveBeenCalledTimes(1);
    expect(mockLimit).toHaveBeenCalledWith(1);
  });

  it("returns null when no matching enabled owned model exists", async () => {
    mockLimit.mockResolvedValueOnce([]);

    const result = await findOwnedEnabledModel("user-1", "missing-id", [
      "embedding",
    ]);

    expect(result).toBeNull();
    expect(mockSelect).toHaveBeenCalledTimes(1);
  });

  it("returns null immediately without querying DB when types is empty", async () => {
    const result = await findOwnedEnabledModel("user-1", "model-uuid-1", []);

    expect(result).toBeNull();
    expect(mockSelect).not.toHaveBeenCalled();
  });
});
