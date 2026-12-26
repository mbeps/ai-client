import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { agent } from "@/drizzle/schemas/agent-schema";
import { whereOwner } from "@/lib/db/where-owner";

describe("whereOwner", () => {
  it("matches a single resource ID and its owner", () => {
    const { sql, params } = new PgDialect().sqlToQuery(
      whereOwner(agent, "agent-1", "user-1"),
    );

    expect(sql).toContain('"agent"."id" in ($1)');
    expect(sql).toContain('"agent"."user_id" = $2');
    expect(params).toEqual(["agent-1", "user-1"]);
  });

  it("matches multiple resource IDs and their owner", () => {
    const { sql, params } = new PgDialect().sqlToQuery(
      whereOwner(agent, ["agent-1", "agent-2"], "user-1"),
    );

    expect(sql).toContain('"agent"."id" in ($1, $2)');
    expect(params).toEqual(["agent-1", "agent-2", "user-1"]);
  });
});
