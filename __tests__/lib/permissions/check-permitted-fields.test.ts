import { describe, expect, it } from "vitest";
import { checkPermittedFields } from "@/lib/permissions/check-permitted-fields";

describe("checkPermittedFields", () => {
  it("lets the owner write anything", () => {
    const data = { name: "A", tools: ["x"] };
    expect(checkPermittedFields("project", "owner", data)).toEqual({
      ok: true,
      value: data,
    });
  });

  it("lets an editor write allowlisted fields", () => {
    const data = { name: "A", description: "B" };
    expect(checkPermittedFields("project", "editor", data)).toEqual({
      ok: true,
      value: data,
    });
  });

  it("rejects the whole payload when an editor sends a reference field", () => {
    const result = checkPermittedFields("project", "editor", {
      name: "A",
      knowledgebaseId: "kb",
      tools: [],
    });
    expect(result).toEqual({
      ok: false,
      error: {
        code: "FORBIDDEN",
        message: "Forbidden Fields: knowledgebaseId, tools",
      },
    });
  });

  it.each(["viewer", "user"] as const)("rejects any field from %s", (role) => {
    const result = checkPermittedFields("chat", role, { title: "x" });
    expect(result.ok).toBe(false);
  });

  it("accepts an empty payload from a non-owner", () => {
    expect(checkPermittedFields("chat", "viewer", {})).toEqual({
      ok: true,
      value: {},
    });
  });

  it("ignores undefined values but still rejects explicit null on forbidden fields", () => {
    expect(
      checkPermittedFields("project", "editor", {
        name: "A",
        tools: undefined,
      }),
    ).toEqual({
      ok: true,
      value: { name: "A", tools: undefined },
    });

    const nullResult = checkPermittedFields("project", "editor", {
      name: "A",
      knowledgebaseId: null,
    });
    expect(nullResult).toEqual({
      ok: false,
      error: {
        code: "FORBIDDEN",
        message: "Forbidden Fields: knowledgebaseId",
      },
    });
  });
});
