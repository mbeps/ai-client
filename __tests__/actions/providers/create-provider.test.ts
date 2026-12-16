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
  for (const m of ["select", "from", "where", "insert", "values", "returning"]) {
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
  encrypt: vi.fn().mockReturnValue("encrypted-key"),
}));

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  }),
}));

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createProvider } from "@/actions/providers/create-provider";
import { ERROR_CODE } from "@/lib/error/error-code";

describe("createProvider action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.select.mockReturnValue(chainable);
    chainable.from.mockReturnValue(chainable);
    chainable.where.mockResolvedValue([{ total: 0 }]);
    chainable.insert.mockReturnValue(chainable);
    chainable.values.mockReturnValue(chainable);
  });

  it("rejects invalid input schema", async () => {
    const res = await createProvider({} as any);
    expect(res.ok).toBe(false);
  });

  it("rejects blocked SSRF baseUrl", async () => {
    isBlockedUrlMock.mockResolvedValueOnce(true);

    const res = await createProvider({
      name: "Local",
      apiKey: "sk-proj-123",
      baseUrl: "http://127.0.0.1:8000",
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.FORBIDDEN);
    }
    expect(chainable.insert).not.toHaveBeenCalled();
  });

  it("rejects when user already has 100 providers", async () => {
    chainable.where.mockResolvedValueOnce([{ total: 100 }]);

    const res = await createProvider({
      name: "OpenAI",
      apiKey: "sk-proj-123",
      baseUrl: "https://api.openai.com/v1",
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
    expect(chainable.insert).not.toHaveBeenCalled();
  });

  it("encrypts api key and creates provider record", async () => {
    const created = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "OpenAI",
      providerType: "openai",
    };
    chainable.returning.mockResolvedValueOnce([created]);

    const res = await createProvider({
      name: "OpenAI",
      apiKey: "sk-proj-123",
      baseUrl: "https://api.openai.com/v1",
    });

    expect(res).toEqual({
      ok: true,
      value: { ...created, apiKey: null, headers: null },
    });
    expect(chainable.insert).toHaveBeenCalled();
  });
});
