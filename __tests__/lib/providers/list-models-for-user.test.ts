vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NODE_ENV: "test",
  },
}));

const chainable = vi.hoisted(() => {
  const c = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const m of ["select", "from", "innerJoin", "where", "orderBy"]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

import { PgDialect } from "drizzle-orm/pg-core";
import { ZodError } from "zod";
import { listModelsFilterSchema } from "@/schemas/providers/provider-registry";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listModelsForUser } from "@/lib/providers/list-models-for-user";
import { ERROR_CODE } from "@/lib/error/error-code";

const PROVIDER_ID = "11111111-1111-4111-8111-111111111111";

describe("listModelsForUser service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.innerJoin.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.orderBy.mockResolvedValue([]);
  });

  it("returns INVALID_INPUT for invalid providerId or type", async () => {
    const badProvider = await listModelsForUser("user-1", { providerId: "not-a-uuid" });
    expect(badProvider.ok).toBe(false);
    if (!badProvider.ok) {
      expect(badProvider.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }

    const badType = await listModelsForUser("user-1", { type: "invalid" });
    expect(badType.ok).toBe(false);
    if (!badType.ok) {
      expect(badType.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
    expect(chainable.select).not.toHaveBeenCalled();
  });

  it("returns all active models for user's configured providers", async () => {
    const mockModels = [{ id: "m-1", label: "Model 1", providerName: "OpenAI" }];
    chainable.orderBy.mockResolvedValueOnce(mockModels);

    const res = await listModelsForUser("user-1");
    expect(res).toEqual({ ok: true, value: mockModels });
  });

  it("filters models by chat type and enabled true", async () => {
    chainable.orderBy.mockResolvedValueOnce([]);

    const res = await listModelsForUser("user-1", { type: "chat", isEnabled: true, providerId: PROVIDER_ID });
    expect(res).toEqual({ ok: true, value: [] });
    expect(chainable.where).toHaveBeenCalled();
  });

  it("filters models by embedding type and enabled false", async () => {
    chainable.orderBy.mockResolvedValueOnce([]);

    const res = await listModelsForUser("user-1", { type: "embedding", isEnabled: false });
    expect(res).toEqual({ ok: true, value: [] });
    expect(chainable.where).toHaveBeenCalled();
  });

  it("filters models by both type", async () => {
    chainable.orderBy.mockResolvedValueOnce([]);

    const res = await listModelsForUser("user-1", { type: "both" });
    expect(res).toEqual({ ok: true, value: [] });
    expect(chainable.where).toHaveBeenCalled();
  });

  it("handles filters object with undefined values", async () => {
    chainable.orderBy.mockResolvedValueOnce([]);

    const res = await listModelsForUser("user-1", {});
    expect(res).toEqual({ ok: true, value: [] });
    expect(chainable.where).toHaveBeenCalled();
  });

  it("scopes both tables to the actor and orders by provider then model label", async () => {
    await listModelsForUser("owner-123", { type: "chat", isEnabled: true });
    const dialect = new PgDialect();
    const where = dialect.sqlToQuery(chainable.where.mock.calls[0][0]);
    const join = dialect.sqlToQuery(chainable.innerJoin.mock.calls[0][1]);
    expect(where.params).toEqual(["owner-123", true, true, "chat", "both"]);
    expect(join.params).toEqual(["owner-123"]);
    const order = chainable.orderBy.mock.calls[0].map((part) => dialect.sqlToQuery(part).sql);
    expect(order).toEqual(['"ai_provider"."name" asc', '"ai_model"."label" asc']);
  });

  it("masks a database outage with a reference", async () => {
    chainable.orderBy.mockRejectedValueOnce(new Error("private query"));
    const result = await listModelsForUser("user-1");
    expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL", ref: expect.any(String) } });
    expect(JSON.stringify(result)).not.toContain("private query");
  });

  it("isolates validation errors from unexpected parser exceptions", async () => {
    const parse = vi.spyOn(listModelsFilterSchema, "parse")
      .mockImplementationOnce(() => { throw new ZodError([]); })
      .mockImplementationOnce(() => { throw new Error("Parser defect"); });
    try {
      await expect(listModelsForUser("user-1")).resolves.toEqual({
        ok: false, error: { code: "INVALID_INPUT", message: "Invalid input", issues: [] },
      });
      await expect(listModelsForUser("user-1")).rejects.toThrow("Parser defect");
      expect(chainable.select).not.toHaveBeenCalled();
    } finally {
      parse.mockRestore();
    }
  });

});
