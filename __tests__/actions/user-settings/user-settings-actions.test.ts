import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/env", () => ({
  env: {
    DATABASE_URL: "postgresql://test:test@localhost:5432/test",
    BETTER_AUTH_SECRET: "test-secret",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NODE_ENV: "test",
  },
}));

const revalidatePathMock = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue({}) }));

const chainable = vi.hoisted(() => {
  const c: any = {};
  for (const m of [
    "select",
    "from",
    "where",
    "insert",
    "values",
    "onConflictDoUpdate",
  ]) {
    c[m] = vi.fn().mockImplementation(() => c);
  }
  c.returning = vi.fn().mockResolvedValue([]);
  c.then = (onFulfilled: any) => Promise.resolve([]).then(onFulfilled);
  return c;
});

vi.mock("@/drizzle/db", () => ({ db: chainable }));

const requireSessionMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-session", () => ({
  requireSession: requireSessionMock,
}));

import { ROUTES } from "@/config/routes";
import { getUserSettings } from "@/actions/user-settings/get-user-settings";
import { updateUserSettings } from "@/actions/user-settings/update-user-settings";

describe("user settings actions", () => {
  const userId = "user-123";

  beforeEach(() => {
    vi.clearAllMocks();
    requireSessionMock.mockResolvedValue({
      user: { id: userId, email: "test@example.com" },
      session: { id: "sess-1" },
    });
    for (const m of [
      "select",
      "from",
      "where",
      "insert",
      "values",
      "onConflictDoUpdate",
    ]) {
      chainable[m].mockImplementation(() => chainable);
    }
    chainable.returning.mockResolvedValue([]);
    chainable.then = (onFulfilled: any) => Promise.resolve([]).then(onFulfilled);
  });

  describe("getUserSettings", () => {
    it("returns null when no settings row exists for user", async () => {
      chainable.then = (onFulfilled: any) => Promise.resolve([]).then(onFulfilled);

      const result = await getUserSettings();
      expect(result).toEqual({ ok: true, value: null });
    });

    it("returns settings row when found", async () => {
      const mockSettings = {
        id: "settings-1",
        userId,
        globalSystemPrompt: "You are a helpful assistant.",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      chainable.then = (onFulfilled: any) => Promise.resolve([mockSettings]).then(onFulfilled);

      const result = await getUserSettings();
      expect(result).toEqual({ ok: true, value: mockSettings });
    });
  });

  describe("updateUserSettings", () => {
    it("upserts settings with provided globalSystemPrompt and calls revalidatePath", async () => {
      const updatedRow = {
        id: "settings-1",
        userId,
        globalSystemPrompt: "Custom prompt",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      chainable.returning.mockResolvedValueOnce([updatedRow]);

      const result = await updateUserSettings({
        globalSystemPrompt: "Custom prompt",
      });

      expect(result).toEqual({ ok: true, value: updatedRow });
      expect(chainable.insert).toHaveBeenCalled();
      expect(chainable.onConflictDoUpdate).toHaveBeenCalled();
      expect(revalidatePathMock).toHaveBeenCalledWith(ROUTES.SETTINGS.APP.path);
    });

    it("does not overwrite globalSystemPrompt when omitted", async () => {
      const updatedRow = {
        id: "settings-1",
        userId,
        globalSystemPrompt: "Existing prompt",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      chainable.returning.mockResolvedValueOnce([updatedRow]);

      const result = await updateUserSettings({});

      expect(result).toEqual({ ok: true, value: updatedRow });
      expect(chainable.values).toHaveBeenCalledWith({ userId });
    });

    it("upserts settings with memoryEnabled when provided", async () => {
      const updatedRow = {
        id: "settings-1",
        userId,
        globalSystemPrompt: null,
        memoryEnabled: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      chainable.returning.mockResolvedValueOnce([updatedRow]);

      const result = await updateUserSettings({
        memoryEnabled: true,
      });

      expect(result).toEqual({ ok: true, value: updatedRow });
      expect(chainable.values).toHaveBeenCalledWith(
        expect.objectContaining({
          userId,
          memoryEnabled: true,
        }),
      );
    });

    it("upserts settings with memoryEnabled false when provided as false", async () => {
      const updatedRow = {
        id: "settings-1",
        userId,
        globalSystemPrompt: null,
        memoryEnabled: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      chainable.returning.mockResolvedValueOnce([updatedRow]);

      const result = await updateUserSettings({
        memoryEnabled: false,
      });

      expect(result).toEqual({ ok: true, value: updatedRow });
      expect(chainable.values).toHaveBeenCalledWith(
        expect.objectContaining({
          userId,
          memoryEnabled: false,
        }),
      );
    });

    it("upserts settings with defaultAutoApprove true when provided", async () => {
      const updatedRow = {
        id: "settings-1",
        userId,
        defaultAutoApprove: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      chainable.returning.mockResolvedValueOnce([updatedRow]);

      const result = await updateUserSettings({
        defaultAutoApprove: true,
      });

      expect(result).toEqual({ ok: true, value: updatedRow });
      expect(chainable.values).toHaveBeenCalledWith(
        expect.objectContaining({
          userId,
          defaultAutoApprove: true,
        }),
      );
      expect(chainable.onConflictDoUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          set: expect.objectContaining({
            defaultAutoApprove: true,
          }),
        }),
      );
    });

    it("upserts settings with defaultAutoApprove false when provided as false", async () => {
      const updatedRow = {
        id: "settings-1",
        userId,
        defaultAutoApprove: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      chainable.returning.mockResolvedValueOnce([updatedRow]);

      const result = await updateUserSettings({
        defaultAutoApprove: false,
      });

      expect(result).toEqual({ ok: true, value: updatedRow });
      expect(chainable.values).toHaveBeenCalledWith(
        expect.objectContaining({
          userId,
          defaultAutoApprove: false,
        }),
      );
    });
  });
});

