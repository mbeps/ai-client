import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACTIONS,
  EDITOR_FIELDS,
  RESOURCE_KINDS,
  ROLE_RANK,
} from "@/config/permissions";
import { checkPermittedFields } from "@/lib/permissions/check-permitted-fields";
import { requireAccess } from "@/lib/permissions/require-access";
import type { Action } from "@/types/sharing/action";
import type { ResourceKind } from "@/types/sharing/resource-kind";
import type { Role } from "@/types/sharing/role";

const mockGetAccess = vi.hoisted(() => vi.fn());

vi.mock("@/lib/permissions/get-access", () => ({
  getAccess: mockGetAccess,
}));

const MUTATING_ACTIONS: readonly Action[] = ["use", "update", "delete", "share"];
const OWNER_ONLY_ACTIONS: readonly Action[] = ["delete", "share"];
const FORBIDDEN_EDITOR_FIELDS: Record<ResourceKind, readonly string[]> = {
  chat: ["userId", "projectId", "agentId"],
  project: ["userId", "tools", "knowledgebaseIds", "skillIds", "promptIds"],
  agent: [
    "userId",
    "tools",
    "modelId",
    "knowledgebaseIds",
    "skillIds",
    "promptIds",
    "subagentIds",
  ],
  knowledgebase: ["userId", "embeddingModelId", "status"],
  workflow: ["userId", "webhookSecret", "scheduleEnabled"],
  prompt: ["userId", "projectIds", "assistantIds"],
  skill: ["userId", "enabled", "projectIds", "assistantIds"],
};

describe("cross-kind security matrix", () => {
  beforeEach(() => {
    mockGetAccess.mockReset();
  });

  describe.each(RESOURCE_KINDS)("resource kind: %s", (kind) => {
    it("returns NOT_FOUND with no existence leak when caller has no access", async () => {
      mockGetAccess.mockResolvedValue(null);

      for (const action of ACTIONS) {
        const result = await requireAccess("intruder", kind, "res-1", action);
        expect(result).toEqual({
          ok: false,
          error: { code: "NOT_FOUND", message: "Not Found" },
        });
      }
    });

    it("allows viewer to read and denies every mutating action with FORBIDDEN", async () => {
      mockGetAccess.mockResolvedValue({ role: "viewer", ownerId: "owner-1" });

      const readResult = await requireAccess("viewer-1", kind, "res-1", "read");
      expect(readResult).toEqual({
        ok: true,
        value: { role: "viewer", ownerId: "owner-1" },
      });

      for (const action of MUTATING_ACTIONS) {
        const result = await requireAccess("viewer-1", kind, "res-1", action);
        expect(result).toEqual({
          ok: false,
          error: { code: "FORBIDDEN", message: "Forbidden" },
        });
      }
    });

    it("allows user to read/use and denies update/delete/share with FORBIDDEN", async () => {
      mockGetAccess.mockResolvedValue({ role: "user", ownerId: "owner-1" });

      for (const action of ["read", "use"] as const) {
        const result = await requireAccess("user-1", kind, "res-1", action);
        expect(result.ok).toBe(true);
      }

      for (const action of ["update", "delete", "share"] as const) {
        const result = await requireAccess("user-1", kind, "res-1", action);
        expect(result).toEqual({
          ok: false,
          error: { code: "FORBIDDEN", message: "Forbidden" },
        });
      }
    });

    it("allows editor to read/use/update and denies delete/share with FORBIDDEN", async () => {
      mockGetAccess.mockResolvedValue({ role: "editor", ownerId: "owner-1" });

      for (const action of ["read", "use", "update"] as const) {
        const result = await requireAccess("editor-1", kind, "res-1", action);
        expect(result.ok).toBe(true);
      }

      for (const action of OWNER_ONLY_ACTIONS) {
        const result = await requireAccess("editor-1", kind, "res-1", action);
        expect(result).toEqual({
          ok: false,
          error: { code: "FORBIDDEN", message: "Forbidden" },
        });
      }
    });

    it("allows owner every action", async () => {
      mockGetAccess.mockResolvedValue({ role: "owner", ownerId: "owner-1" });

      for (const action of ACTIONS) {
        const result = await requireAccess("owner-1", kind, "res-1", action);
        expect(result).toEqual({
          ok: true,
          value: { role: "owner", ownerId: "owner-1" },
        });
      }
    });

    it("rejects disallowed and reference fields for editors without silent drop", () => {
      const forbiddenFields = FORBIDDEN_EDITOR_FIELDS[kind];
      for (const field of forbiddenFields) {
        const result = checkPermittedFields(kind, "editor", { [field]: "x" });
        expect(result).toEqual({
          ok: false,
          error: {
            code: "FORBIDDEN",
            message: `Forbidden Fields: ${field}`,
          },
        });
      }
    });

    it("permits every allowlisted editor field for editors and owners", () => {
      const payload = Object.fromEntries(
        EDITOR_FIELDS[kind].map((field) => [field, "ok"]),
      );

      expect(checkPermittedFields(kind, "editor", payload)).toEqual({
        ok: true,
        value: payload,
      });
      expect(checkPermittedFields(kind, "owner", payload)).toEqual({
        ok: true,
        value: payload,
      });
    });

    it("rejects every field for viewer and user roles", () => {
      const firstField = EDITOR_FIELDS[kind][0];
      const lowRoles: readonly Role[] = ["viewer", "user"];
      for (const role of lowRoles) {
        expect(ROLE_RANK[role]).toBeLessThan(ROLE_RANK.editor);
        expect(
          checkPermittedFields(kind, role, { [firstField]: "x" }),
        ).toEqual({
          ok: false,
          error: {
            code: "FORBIDDEN",
            message: `Forbidden Fields: ${firstField}`,
          },
        });
      }
    });
  });
});
