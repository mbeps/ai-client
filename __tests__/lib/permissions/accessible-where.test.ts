import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/drizzle/db", async () => {
  const { drizzle } = await import("drizzle-orm/node-postgres");
  return { db: drizzle.mock() };
});

import { accessibleWhere } from "@/lib/permissions/accessible-where";

const dialect = new PgDialect();

describe("accessibleWhere", () => {
  it("matches owned rows or grants of at least the needed role", () => {
    const { sql, params } = dialect.sqlToQuery(
      accessibleWhere("project", "u1", "use"),
    );
    expect(sql).toContain('"project"."user_id" = $1');
    expect(sql).toContain("exists");
    expect(sql).toContain('"project_share"."role" in');
    expect(params).toEqual(["u1", "u1", "user", "editor"]);
  });

  it("includes every grantable role for read", () => {
    const { params } = dialect.sqlToQuery(accessibleWhere("chat", "u1", "read"));
    expect(params).toEqual(["u1", "u1", "viewer", "user", "editor"]);
  });

  it("collapses owner-only actions to the ownership check", () => {
    const { sql, params } = dialect.sqlToQuery(
      accessibleWhere("skill", "u1", "share"),
    );
    expect(sql).not.toContain("exists");
    expect(params).toEqual(["u1"]);
  });
});
