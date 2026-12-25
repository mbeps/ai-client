import { getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { RESOURCE_KINDS } from "@/config/permissions";
import { SHARE_REGISTRY } from "@/lib/permissions/registry";

describe("SHARE_REGISTRY", () => {
  it("wires every kind to an owned table and its own grant table", () => {
    for (const kind of RESOURCE_KINDS) {
      const { table, shareTable } = SHARE_REGISTRY[kind];
      expect(table.id).toBeDefined();
      expect(table.userId).toBeDefined();
      expect(getTableName(shareTable)).toBe(`${kind}_share`);
    }
  });
});
