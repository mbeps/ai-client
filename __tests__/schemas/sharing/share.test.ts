import { describe, expect, it } from "vitest";
import { addShareSchema, removeShareSchema, updateShareRoleSchema } from "@/schemas/sharing/share";

describe("sharing schemas", () => {
  it("normalises the email", () => {
    expect(
      addShareSchema.parse({ kind: "chat", id: "1", email: " A@B.com ", role: "viewer" }).email,
    ).toBe("a@b.com");
  });

  it("never accepts owner as a grant role", () => {
    expect(
      addShareSchema.safeParse({ kind: "chat", id: "1", email: "a@b.com", role: "owner" }).success,
    ).toBe(false);
    expect(
      updateShareRoleSchema.safeParse({ kind: "chat", id: "1", granteeId: "u", role: "owner" }).success,
    ).toBe(false);
  });

  it("requires a grantee id to remove", () => {
    expect(removeShareSchema.safeParse({ kind: "chat", id: "1" }).success).toBe(false);
  });
});
