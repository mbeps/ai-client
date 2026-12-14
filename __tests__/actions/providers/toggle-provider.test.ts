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
  for (const m of ["select", "from", "where", "update", "set", "returning"]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: vi.fn().mockResolvedValue({
    user: { id: "user-1", name: "Test User", email: "test@example.com" },
    session: { id: "session-1" },
  }),
}));

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  }),
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { toggleProvider } from "@/actions/providers/toggle-provider";
import { ERROR_CODE } from "@/lib/error/error-code";

const PROV_ID = "11111111-1111-4111-8111-111111111111";

describe("toggleProvider action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
  });

  it("returns INVALID_INPUT for non-UUID providerId or non-boolean enabled", async () => {
    const badId = await toggleProvider("not-a-uuid", true);
    expect(badId.ok).toBe(false);
    if (!badId.ok) {
      expect(badId.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }

    const badEnabled = await toggleProvider(PROV_ID, "yes" as any);
    expect(badEnabled.ok).toBe(false);
    if (!badEnabled.ok) {
      expect(badEnabled.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("throws NotFound if provider does not exist", async () => {
    chainable.returning.mockResolvedValueOnce([]);

    const res = await toggleProvider(PROV_ID, true);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
  });

  it("toggles provider enabled flag successfully", async () => {
    chainable.returning.mockResolvedValueOnce([{ id: PROV_ID, isEnabled: true }]);

    const res = await toggleProvider(PROV_ID, true);
    expect(res).toEqual({ ok: true, value: undefined });
  });
});
