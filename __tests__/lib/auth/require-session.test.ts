import { beforeEach, describe, expect, it, vi } from "vitest";

const getSessionMock = vi.hoisted(() => vi.fn());
const headersMock = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({
  headers: headersMock,
}));

vi.mock("@/lib/auth/auth", () => ({
  auth: {
    api: {
      getSession: getSessionMock,
    },
  },
}));

import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { requireSession } from "@/lib/auth/require-session";

describe("requireSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    headersMock.mockResolvedValue(new Headers());
  });

  it("returns the session when user is authenticated", async () => {
    const mockSession = {
      user: { id: "user-123", email: "user@example.com" },
      session: { id: "session-456" },
    };
    getSessionMock.mockResolvedValueOnce(mockSession);

    const result = await requireSession();
    expect(result).toBe(mockSession);
    expect(getSessionMock).toHaveBeenCalledTimes(1);
  });

  it("throws Unauthorized AppException when session is null", async () => {
    getSessionMock.mockResolvedValueOnce(null);

    await expect(requireSession()).rejects.toThrow("Unauthorized");
    getSessionMock.mockResolvedValueOnce(null);
    try {
      await requireSession();
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).error.code).toBe(ERROR_CODE.UNAUTHORIZED);
    }
  });
});



describe("readRequestSession", () => {
  it("returns the request session or an explicit absence", async () => {
    const { readRequestSession } = await import("@/lib/auth/read-request-session");
    const value = { user: { id: "user-1" }, session: { id: "session-1" } };
    getSessionMock.mockResolvedValueOnce(value).mockResolvedValueOnce(null);
    await expect(readRequestSession()).resolves.toEqual({ ok: true, value });
    await expect(readRequestSession()).resolves.toMatchObject({
      ok: false,
      error: { code: "UNAUTHORIZED" },
    });
  });

  it("masks database errors but preserves Next control flow", async () => {
    const { readRequestSession } = await import("@/lib/auth/read-request-session");
    const signal = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/login;307;",
    });
    getSessionMock.mockRejectedValueOnce(new Error("secret")).mockRejectedValueOnce(signal);
    const result = await readRequestSession();
    expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL", ref: expect.any(String) } });
    expect(JSON.stringify(result)).not.toContain("secret");
    await expect(readRequestSession()).rejects.toBe(signal);
  });
});
