import { arrayOverlapsSql } from "@/lib/db/unbind-array-refs/arrayOverlapsSql";
import { clearWorkflowNodeAgentId } from "@/lib/db/unbind-array-refs/clearWorkflowNodeAgentId";
import { removeIdsFromArraySql } from "@/lib/db/unbind-array-refs/removeIdsFromArraySql";
import { toSqlTextArray } from "@/lib/db/unbind-array-refs/to-sql-text-array";
import { unbindDeletedModelRefs } from "@/lib/db/unbind-array-refs/unbindDeletedModelRefs";
import { unbindToolPrefixesFromArrayColumn } from "@/lib/db/unbind-array-refs/unbindToolPrefixesFromArrayColumn";
import { unbindWorkflowNodeJsonArray } from "@/lib/db/unbind-array-refs/unbindWorkflowNodeJsonArray";
import { unbindWorkflowNodeMcpRefs } from "@/lib/db/unbind-array-refs/unbindWorkflowNodeMcpRefs";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import {
} from "@/lib/db/unbind-array-refs/toSqlTextArray";
import { agent } from "@/drizzle/schemas/agent-schema";
import { project } from "@/drizzle/schemas/project-schema";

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

  it("compiles toSqlTextArray([]) to '{}' and non-empty arrays to ARRAY[...]::text[]", () => {
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(toSqlTextArray([])).sql).toBe("'{}'::text[]");

    const nonEmpty = dialect.sqlToQuery(toSqlTextArray(["a", "b"]));
    expect(nonEmpty.sql).toBe("ARRAY[$1, $2]::text[]");
    expect(nonEmpty.params).toEqual(["a", "b"]);

    expect(
      dialect.sqlToQuery(removeIdsFromArraySql(agent.subagentIds, [])).sql,
    ).toContain("'{}'::text[]");
    expect(
      dialect.sqlToQuery(arrayOverlapsSql(agent.subagentIds, [])).sql,
    ).toContain("'{}'::text[]");
  });

  it("clears workflow node agentId for non-empty ids", async () => {
    let capturedWhere: SQL | undefined;
    const tx = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({ __subquery: true })),
        })),
      })),
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(async (predicate: SQL) => {
            capturedWhere = predicate;
          }),
        })),
      })),
    };

    await clearWorkflowNodeAgentId(tx as never, "user-1", ["agent-1"]);
    expect(tx.update).toHaveBeenCalledOnce();
    const whereQuery = new PgDialect().sqlToQuery(capturedWhere!);
    expect(whereQuery.params).toContain("ai_step");
    expect(whereQuery.sql).toContain("->>'agentId' = ANY(");
  });

  it("unbindToolPrefixesFromArrayColumn returns early for empty serverIds", async () => {
    const tx = { update: vi.fn(), select: vi.fn() };
    await unbindToolPrefixesFromArrayColumn(tx as never, agent, [], "user-1");
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("unbindToolPrefixesFromArrayColumn strips split_part prefixes globally and user-scoped while preserving NULL", async () => {
    const calls: Array<{ set: Record<string, SQL>; where: SQL }> = [];
    const tx = {
      select: vi.fn(),
      update: vi.fn(() => ({
        set: vi.fn((values: Record<string, SQL>) => ({
          where: vi.fn(async (predicate: SQL) => {
            calls.push({ set: values, where: predicate });
          }),
        })),
      })),
    };

    await unbindToolPrefixesFromArrayColumn(tx as never, agent, ["srv-1"]);
    await unbindToolPrefixesFromArrayColumn(
      tx as never,
      project,
      ["srv-1"],
      "user-1",
    );

    expect(calls).toHaveLength(2);
    const dialect = new PgDialect();

    const globalSet = dialect.sqlToQuery(calls[0].set.tools);
    const globalWhere = dialect.sqlToQuery(calls[0].where);
    expect(globalSet.sql).toContain("split_part(x, ':', 1) = ANY(");
    expect(globalSet.params).toEqual(["srv-1"]);
    expect(globalWhere.sql).toContain("is not null");
    expect(globalWhere.sql).toContain("split_part(x, ':', 1) = ANY(");
    expect(globalWhere.sql).not.toContain('"user_id" =');

    const scopedWhere = dialect.sqlToQuery(calls[1].where);
    expect(scopedWhere.sql).toContain('"user_id" =');
    expect(scopedWhere.params).toContain("user-1");
  });

  it("unbindWorkflowNodeMcpRefs returns early for empty serverIds", async () => {
    const tx = { update: vi.fn(), select: vi.fn() };
    await unbindWorkflowNodeMcpRefs(tx as never, [], "user-1");
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.select).not.toHaveBeenCalled();
  });

  it("unbindWorkflowNodeMcpRefs updates mcpServerIds and toolIds globally and user-scoped", async () => {
    const calls: Array<{ set: { data: SQL }; where: SQL }> = [];
    const tx = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({ __subquery: true })),
        })),
      })),
      update: vi.fn(() => ({
        set: vi.fn((values: { data: SQL }) => ({
          where: vi.fn(async (predicate: SQL) => {
            calls.push({ set: values, where: predicate });
          }),
        })),
      })),
    };

    await unbindWorkflowNodeMcpRefs(tx as never, ["srv-1"]);
    await unbindWorkflowNodeMcpRefs(tx as never, ["srv-1"], "user-1");

    expect(calls).toHaveLength(4);
    const dialect = new PgDialect();

    expect(dialect.sqlToQuery(calls[0].set.data).sql).toContain("mcpServerIds");
    expect(dialect.sqlToQuery(calls[0].where).sql).toContain("jsonb_typeof(");
    expect(dialect.sqlToQuery(calls[0].where).sql).not.toContain("in (");

    expect(dialect.sqlToQuery(calls[1].set.data).sql).toContain("toolIds");
    expect(dialect.sqlToQuery(calls[1].set.data).sql).toContain(
      "split_part(elem, ':', 1) = ANY(",
    );

    expect(dialect.sqlToQuery(calls[2].where).sql).toContain("in");
    expect(dialect.sqlToQuery(calls[3].where).sql).toContain("in");
  });

  it("unbindDeletedModelRefs returns early when deletedRows is empty", async () => {
    const tx = { select: vi.fn(), update: vi.fn() };
    await unbindDeletedModelRefs(tx as never, "user-1", []);
    expect(tx.select).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("unbindDeletedModelRefs unbinds both id and slug when no surviving provider has slug", async () => {
    const whereClauses: SQL[] = [];
    const setPayloads: Array<Record<string, unknown>> = [];
    const tx = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(async () => []),
        })),
      })),
      update: vi.fn(() => ({
        set: vi.fn((values: Record<string, unknown>) => {
          setPayloads.push(values);
          return {
            where: vi.fn(async (predicate: SQL) => {
              whereClauses.push(predicate);
            }),
          };
        }),
      })),
    };

    await unbindDeletedModelRefs(tx as never, "user-1", [
      { id: "row-1", modelId: "gpt-4o" },
    ]);

    expect(tx.update).toHaveBeenCalledTimes(3);
    expect(setPayloads[0]).toEqual({ modelId: null });
    expect(setPayloads[1]).toEqual({ modelId: null });

    const dialect = new PgDialect();
    const agentWhere = dialect.sqlToQuery(whereClauses[0]);
    expect(agentWhere.params).toContain("row-1");
    expect(agentWhere.params).toContain("gpt-4o");

    const nodeWhere = dialect.sqlToQuery(whereClauses[2]);
    expect(nodeWhere.sql).toContain("->>'modelId' = ANY(");
    expect(nodeWhere.sql).not.toContain("ai_step");
    expect(nodeWhere.params).toContain("row-1");
    expect(nodeWhere.params).toContain("gpt-4o");
  });

  it("unbindDeletedModelRefs preserves slug when another provider still has it", async () => {
    const whereClauses: SQL[] = [];
    const tx = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(async () => [{ modelId: "gpt-4o" }]),
        })),
      })),
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(async (predicate: SQL) => {
            whereClauses.push(predicate);
          }),
        })),
      })),
    };

    await unbindDeletedModelRefs(tx as never, "user-1", [
      { id: "row-1", modelId: "gpt-4o" },
    ]);

    const dialect = new PgDialect();
    const agentWhere = dialect.sqlToQuery(whereClauses[0]);
    expect(agentWhere.params).toContain("row-1");
    expect(agentWhere.params).not.toContain("gpt-4o");
  });
});
