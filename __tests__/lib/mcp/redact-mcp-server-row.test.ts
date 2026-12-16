import { describe, expect, it, vi } from "vitest";

vi.mock("@/drizzle/db", () => ({ db: {} }));

import { redactMcpServerRow } from "@/lib/mcp/resolve-effective-mcp-server";

describe("redactMcpServerRow", () => {
  it("redacts credentials without modifying the original row", () => {
    const row = { id: "server", headers: "encrypted", oauthClientSecret: "secret" };
    expect(redactMcpServerRow(row)).toEqual({
      id: "server", headers: "[REDACTED]", oauthClientSecret: "[REDACTED]",
    });
    expect(row.headers).toBe("encrypted");
  });

  it("normalizes missing credentials to null", () => {
    expect(redactMcpServerRow({ headers: null, oauthClientSecret: null })).toEqual({
      headers: null, oauthClientSecret: null,
    });
  });
});
