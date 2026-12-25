import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockFrom, mockWhere, mockAccessibleWhere } = vi.hoisted(
  () => ({
    mockSelect: vi.fn(),
    mockFrom: vi.fn(),
    mockWhere: vi.fn(),
    mockAccessibleWhere: vi.fn(() => true),
  }),
);

vi.mock("@/drizzle/db", () => ({
  db: { select: mockSelect },
}));
vi.mock("@/lib/permissions/accessible-where", () => ({
  accessibleWhere: mockAccessibleWhere,
}));

import { filterAccessibleKbIds } from "@/lib/knowledgebase/filter-accessible-kb-ids";

describe("filterAccessibleKbIds", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockReturnValue({ from: mockFrom });
    mockFrom.mockReturnValue({ where: mockWhere });
  });

  it("returns empty array without querying DB when targetKbIds is empty", async () => {
    expect(await filterAccessibleKbIds("user-1", [])).toEqual([]);
    expect(await filterAccessibleKbIds("user-1", ["", ""])).toEqual([]);
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("filters to accessible KB IDs while preserving input order", async () => {
    mockWhere.mockResolvedValueOnce([{ id: "kb-shared" }, { id: "kb-owned" }]);

    const result = await filterAccessibleKbIds("user-1", [
      "kb-owned",
      "kb-blocked",
      "kb-shared",
      "kb-owned",
    ]);

    expect(mockAccessibleWhere).toHaveBeenCalledWith(
      "knowledgebase",
      "user-1",
      "use",
    );
    expect(result).toEqual(["kb-owned", "kb-shared"]);
  });

  it("includes trustedConfigKbIds in the access filter when provided", async () => {
    mockWhere.mockResolvedValueOnce([{ id: "kb-cfg" }]);

    const result = await filterAccessibleKbIds(
      "actor-1",
      ["kb-cfg"],
      ["kb-cfg"],
    );

    expect(mockAccessibleWhere).toHaveBeenCalledWith(
      "knowledgebase",
      "actor-1",
      "use",
    );
    expect(result).toEqual(["kb-cfg"]);
  });
});
