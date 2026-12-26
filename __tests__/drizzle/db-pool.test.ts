import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { NODE_ENV: "development", DATABASE_URL: "postgresql://localhost/test?sslmode=require" },
  on: vi.fn(),
  pool: vi.fn(),
  drizzle: vi.fn(() => "database"),
  error: vi.fn(),
}));

vi.mock("@/config/env", () => ({ env: mocks.env }));
vi.mock("pg", () => ({
  Pool: class {
    on = mocks.on;
    constructor(options: unknown) { mocks.pool(options); }
  },
}));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: mocks.drizzle }));
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ error: mocks.error }) }));

const globalDb = globalThis as typeof globalThis & { __aiClientPgPool?: unknown };
let originalPool: unknown;

describe("PostgreSQL pool setup", () => {
  beforeEach(() => {
    originalPool = globalDb.__aiClientPgPool;
    delete globalDb.__aiClientPgPool;
    vi.resetModules();
    vi.clearAllMocks();
    mocks.env.NODE_ENV = "development";
  });

  afterEach(() => {
    if (originalPool === undefined) delete globalDb.__aiClientPgPool;
    else globalDb.__aiClientPgPool = originalPool;
  });

  it("creates and reuses the development pool across module reloads", async () => {
    const first = await import("@/drizzle/db");
    expect(first.db).toBe("database");
    expect(mocks.drizzle).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        schema: expect.objectContaining({
          chatShare: expect.anything(),
          projectShare: expect.anything(),
          agentShare: expect.anything(),
          knowledgebaseShare: expect.anything(),
          workflowShare: expect.anything(),
          promptShare: expect.anything(),
          skillShare: expect.anything(),
        }),
      }),
    );
    expect(mocks.pool).toHaveBeenCalledOnce();
    expect(mocks.pool).toHaveBeenCalledWith(expect.objectContaining({ max: 10, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000 }));
    expect(mocks.pool.mock.calls[0][0]).toEqual(expect.objectContaining({ connectionString: expect.stringContaining("uselibpqcompat=true") }));
    vi.resetModules();
    await import("@/drizzle/db");
    expect(mocks.pool).toHaveBeenCalledOnce();
    expect(mocks.drizzle).toHaveBeenCalledTimes(2);
  });

  it("uses a separate production pool and logs both Error and non-Error events", async () => {
    mocks.env.NODE_ENV = "production";
    await import("@/drizzle/db");
    expect(mocks.pool).toHaveBeenCalledWith(expect.objectContaining({ max: 20 }));
    expect(globalDb.__aiClientPgPool).toBeUndefined();
    const listener = mocks.on.mock.calls.find(([event]) => event === "error")?.[1];
    expect(listener).toBeTypeOf("function");
    listener(new Error("connection lost"));
    listener("unexpected value");
    expect(mocks.error).toHaveBeenNthCalledWith(1, expect.any(String), { error: "connection lost" });
    expect(mocks.error).toHaveBeenNthCalledWith(2, expect.any(String), { error: "unexpected value" });
  });
});
