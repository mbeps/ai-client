import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import {
  clearWorkflowNodeAgentId,
  unbindWorkflowNodeJsonArray,
} from "@/lib/db/unbind-array-refs";

describe("unbind-array-refs", () => {
  it("returns early without querying when ids array is empty", async () => {
    const tx = {
      update: vi.fn(),
      select: vi.fn(),
    };

    await unbindWorkflowNodeJsonArray(tx as never, "user-1", "subagentIds", []);
    await clearWorkflowNodeAgentId(tx as never, "user-1", []);

    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.select).not.toHaveBeenCalled();
  });

  it("guards SET and WHERE with jsonb_typeof(...) = 'array' so JSONB null or scalar values never crash jsonb_array_elements_text (DB-08)", async () => {
    let capturedSet: { data?: SQL } | undefined;
    let capturedWhere: SQL | undefined;

    const tx = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({ __subquery: true })),
        })),
      })),
      update: vi.fn(() => ({
        set: vi.fn((values: { data?: SQL }) => {
          capturedSet = values;
          return {
            where: vi.fn(async (predicate: SQL) => {
              capturedWhere = predicate;
            }),
          };
        }),
      })),
    };

    await unbindWorkflowNodeJsonArray(tx as never, "user-1", "subagentIds", [
      "agent-1",
    ]);

    expect(tx.update).toHaveBeenCalledOnce();
    expect(capturedSet?.data).toBeDefined();
    expect(capturedWhere).toBeDefined();

    const dialect = new PgDialect();
    const setSql = dialect.sqlToQuery(capturedSet!.data!).sql;
    const whereSql = dialect.sqlToQuery(capturedWhere!).sql;

    expect(setSql).toContain("CASE WHEN jsonb_typeof(");
    expect(setSql).toContain("= 'array' THEN jsonb_set(");
    expect(whereSql).toContain("jsonb_typeof(");
    expect(whereSql).toContain("= 'array'");
    expect(whereSql).toContain("CASE WHEN jsonb_typeof(");
    expect(whereSql).not.toContain("COALESCE(");
  });
});
