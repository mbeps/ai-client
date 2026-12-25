import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  EDITOR_FIELDS,
  POLICY,
  RESOURCE_KINDS,
  ROLE_RANK,
  ROLES,
} from "@/config/permissions";
import { SHARE_REGISTRY } from "@/lib/permissions/registry";

describe("permissions config", () => {
  it("defines a rule for every kind and action", () => {
    for (const kind of RESOURCE_KINDS) {
      expect(Object.keys(POLICY[kind]).sort()).toEqual([...ACTIONS].sort());
    }
  });

  it("keeps delete and share owner-only and read the lowest grantable role", () => {
    for (const kind of RESOURCE_KINDS) {
      expect(POLICY[kind].delete).toBe("owner");
      expect(POLICY[kind].share).toBe("owner");
      expect(POLICY[kind].read).toBe(ROLES[0]);
    }
  });

  it("orders roles viewer < user < editor < owner", () => {
    expect(ROLE_RANK.viewer).toBeLessThan(ROLE_RANK.user);
    expect(ROLE_RANK.user).toBeLessThan(ROLE_RANK.editor);
    expect(ROLE_RANK.editor).toBeLessThan(ROLE_RANK.owner);
  });

  it("only allowlists columns that exist on each table", () => {
    for (const kind of RESOURCE_KINDS) {
      const columns = Object.keys(SHARE_REGISTRY[kind].table);
      for (const field of EDITOR_FIELDS[kind]) {
        expect(columns).toContain(field);
      }
    }
  });

  it("never lets editors change reference fields", () => {
    const references = [
      "tools",
      "modelId",
      "skillIds",
      "promptIds",
      "subagentIds",
      "knowledgebaseId",
      "knowledgebaseIds",
      "knowledgeBaseIds",
    ];
    for (const kind of RESOURCE_KINDS) {
      for (const field of references) {
        expect(EDITOR_FIELDS[kind] as readonly string[]).not.toContain(field);
      }
    }
  });
});
