import { describe, expect, it } from "vitest";
import { ACTIONS, RESOURCE_KINDS } from "@/config/permissions";
import { can } from "@/lib/permissions/can";

describe("can", () => {
  it("denies when there is no role", () => {
    for (const action of ACTIONS) {
      expect(can(null, "chat", action)).toBe(false);
    }
  });

  it.each([
    ["viewer", { read: true, use: false, update: false, delete: false, share: false }],
    ["user", { read: true, use: true, update: false, delete: false, share: false }],
    ["editor", { read: true, use: true, update: true, delete: false, share: false }],
    ["owner", { read: true, use: true, update: true, delete: true, share: true }],
  ] as const)("applies the matrix to %s on every kind", (role, expected) => {
    for (const kind of RESOURCE_KINDS) {
      for (const action of ACTIONS) {
        expect(can(role, kind, action)).toBe(expected[action]);
      }
    }
  });
});
