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

const isBlockedUrlMock = vi.hoisted(() => vi.fn().mockResolvedValue(false));
vi.mock("@/lib/mcp/url-guard/is-blocked-url", () => ({
  isBlockedUrl: isBlockedUrlMock,
}));

vi.mock("@/lib/encryption/encrypt", () => ({
  encrypt: vi.fn().mockImplementation((val: string) => `enc-${val}`),
}));

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  }),
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateProvider } from "@/actions/providers/update-provider";
import { ERROR_CODE } from "@/lib/error/error-code";

const PROV_ID = "11111111-1111-4111-8111-111111111111";

describe("updateProvider action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
  });

  it("returns INVALID_INPUT for non-UUID providerId", async () => {
    const res = await updateProvider("not-a-uuid", { name: "New Name" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
    expect(chainable.select).not.toHaveBeenCalled();
  });

  it("returns FORBIDDEN for SSRF-blocked baseUrl", async () => {
    isBlockedUrlMock.mockResolvedValueOnce(true);

    const res = await updateProvider(PROV_ID, {
      baseUrl: "http://169.254.169.254",
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.FORBIDDEN);
    }
    expect(chainable.select).not.toHaveBeenCalled();
  });

  it("throws validation error if input payload is empty or invalid", async () => {
    const res = await updateProvider(PROV_ID, {} as any);
    expect(res.ok).toBe(false);
  });

  it("throws NotFound if provider does not exist in database", async () => {
    chainable.where.mockResolvedValueOnce([]);

    const res = await updateProvider(PROV_ID, { name: "New Name" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
  });

  it("updates provider without apiKey or headers, preserving existing", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: PROV_ID,
        userId: "user-1",
        apiKey: "existing-key",
        headers: "existing-headers",
      },
    ]);
    const updated = { id: PROV_ID, name: "New Name" };
    chainable.returning.mockResolvedValueOnce([updated]);

    const res = await updateProvider(PROV_ID, { name: "New Name" });
    expect(res).toEqual({
      ok: true,
      value: { ...updated, apiKey: null, headers: null },
    });
    expect(chainable.set).toHaveBeenCalled();
  });

  it("updates provider with all scalar fields and re-encrypts apiKey and headers", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: PROV_ID,
        userId: "user-1",
        apiKey: "old-key",
        headers: "old-headers",
      },
    ]);
    const updated = {
      id: PROV_ID,
      name: "All Fields",
      baseUrl: "https://api.openai.com/v1",
      isEnabled: false,
      requiresKey: false,
      apiKey: "enc-sk-new",
      headers: 'enc-{"X-Header":"val"}',
    };
    chainable.returning.mockResolvedValueOnce([updated]);

    const res = await updateProvider(PROV_ID, {
      name: "All Fields",
      baseUrl: "https://api.openai.com/v1",
      isEnabled: false,
      requiresKey: false,
      apiKey: "sk-new",
      headers: { "X-Header": "val" },
    });

    expect(res).toEqual({
      ok: true,
      value: { ...updated, apiKey: "[REDACTED]", headers: "[REDACTED]" },
    });
    expect(chainable.set).toHaveBeenCalled();
  });

  it("updates provider with apiKey only, preserving existing headers", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: PROV_ID,
        userId: "user-1",
        apiKey: "old-key",
        headers: "existing-headers-val",
      },
    ]);
    const updated = { id: PROV_ID, apiKey: "enc-sk-updated" };
    chainable.returning.mockResolvedValueOnce([updated]);

    const res = await updateProvider(PROV_ID, { apiKey: "sk-updated" });
    expect(res).toEqual({
      ok: true,
      value: { ...updated, apiKey: "[REDACTED]", headers: null },
    });
  });

  it("updates provider with headers only, preserving existing apiKey", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: PROV_ID,
        userId: "user-1",
        apiKey: "existing-api-key",
        headers: "old-headers",
      },
    ]);
    const updated = { id: PROV_ID, headers: 'enc-{"X-Foo":"bar"}' };
    chainable.returning.mockResolvedValueOnce([updated]);

    const res = await updateProvider(PROV_ID, {
      headers: { "X-Foo": "bar" },
    });
    expect(res).toEqual({
      ok: true,
      value: { ...updated, apiKey: null, headers: "[REDACTED]" },
    });
  });

  it("clears apiKey when requiresKey is set to false without new key, and clears headers when clearHeaders is true", async () => {
    chainable.where.mockResolvedValueOnce([
      {
        id: PROV_ID,
        userId: "user-1",
        apiKey: "old-key",
        headers: "old-headers",
      },
    ]);
    const updated = {
      id: PROV_ID,
      requiresKey: false,
      apiKey: null,
      headers: null,
    };
    chainable.returning.mockResolvedValueOnce([updated]);

    const res = await updateProvider(PROV_ID, {
      requiresKey: false,
      clearHeaders: true,
    });
    expect(res).toEqual({ ok: true, value: updated });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.objectContaining({
        requiresKey: false,
        apiKey: null,
        headers: null,
      }),
    );
  });

  it("throws NotFound if update query returns empty result", async () => {
    chainable.where.mockResolvedValueOnce([
      { id: PROV_ID, userId: "user-1", apiKey: "key", headers: null },
    ]);
    chainable.returning.mockResolvedValueOnce([]);

    const res = await updateProvider(PROV_ID, { name: "Non-existent" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
  });
});
