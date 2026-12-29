import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/models/route";

const { session, quota, list } = vi.hoisted(() => ({
  session: vi.fn(),
  quota: vi.fn(),
  list: vi.fn(),
}));
vi.mock("@/lib/auth/read-request-session", () => ({ readRequestSession: session }));
vi.mock("@/lib/providers/list-models-for-user", () => ({ listModelsForUser: list }));
vi.mock("@/lib/storage/storage-quota", () => ({
  isUserStorageFull: quota,
  STORAGE_LIMIT_MESSAGE: "Storage full",
}));

describe("GET /api/models", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    session.mockResolvedValue({ ok: true, value: { user: { id: "user-1" } } });
    quota.mockResolvedValue(false);
    list.mockResolvedValue({ ok: true, value: [] });
  });

  it("returns a scoped model array without caching", async () => {
    const models = [{ id: "model-1" }];
    list.mockResolvedValueOnce({ ok: true, value: models });
    const response = await GET();
    expect(list).toHaveBeenCalledWith("user-1");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual(models);
  });

  it.each([
    ["UNAUTHORIZED", 401],
    ["INTERNAL", 500],
  ])("returns %s without querying quota or models", async (code, status) => {
    session.mockResolvedValueOnce({ ok: false, error: { code, message: "Unavailable" } });
    const response = await GET();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code, error: "Unavailable" });
    expect(quota).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });

  it("denies full storage without querying models", async () => {
    quota.mockResolvedValueOnce(true);
    const response = await GET();
    expect(response.status).toBe(507);
    expect(await response.json()).toMatchObject({ code: "STORAGE_LIMIT_EXCEEDED" });
    expect(list).not.toHaveBeenCalled();
  });

  it("masks quota outages", async () => {
    quota.mockRejectedValueOnce(new Error("secret"));
    const response = await GET();
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: "INTERNAL", ref: expect.any(String) });
    expect(list).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: "INVALID_INPUT", message: "Invalid input" }, 400],
    [{ code: "INTERNAL", message: "Unavailable", ref: "abcd1234" }, 500],
  ])("preserves service failure %j", async (error, status) => {
    list.mockResolvedValueOnce({ ok: false, error });
    const response = await GET();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code: error.code, error: error.message, ...("ref" in error ? { ref: error.ref } : {}) });
  });

  it("preserves control flow from the quota boundary", async () => {
    const signal = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/login;307;",
    });
    quota.mockRejectedValueOnce(signal);
    await expect(GET()).rejects.toBe(signal);
  });

  it("does not forward a service invariant violation to HTTP", async () => {
    list.mockResolvedValueOnce({ ok: false, error: { code: "UNEXPECTED", message: "secret" } });
    await expect(GET()).rejects.toThrow("Unhandled model listing failure");
  });

});
