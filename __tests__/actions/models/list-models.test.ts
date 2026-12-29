import { beforeEach, describe, expect, it, vi } from "vitest";
import { listModels } from "@/actions/models/list-models";

const { session, quota, list } = vi.hoisted(() => ({
  session: vi.fn(),
  quota: vi.fn(),
  list: vi.fn(),
}));
vi.mock("@/lib/auth/read-request-session", () => ({ readRequestSession: session }));
vi.mock("@/lib/providers/list-models-for-user", () => ({ listModelsForUser: list }));
vi.mock("@/lib/storage/current-user-storage", () => ({ isCurrentUserStorageFull: quota }));

describe("listModels action", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    session.mockResolvedValue({ ok: true, value: { user: { id: "user-1" } } });
    quota.mockResolvedValue(false);
    list.mockResolvedValue({ ok: true, value: [] });
  });

  it("queries the authenticated user's models with the supplied filter", async () => {
    const filters = { type: "chat", isEnabled: true } as const;
    await expect(listModels(filters)).resolves.toEqual({ ok: true, value: [] });
    expect(list).toHaveBeenCalledWith("user-1", filters);
  });

  it("does not query models when the quota guard denies the action", async () => {
    quota.mockResolvedValueOnce(true);
    await expect(listModels()).resolves.toMatchObject({
      ok: false,
      error: { code: "STORAGE_LIMIT_EXCEEDED" },
    });
    expect(session).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });

  it("preserves the typed session failure without querying models", async () => {
    const denied = { ok: false, error: { code: "UNAUTHORIZED", message: "Unauthorized" } };
    session.mockResolvedValueOnce(denied);
    await expect(listModels()).resolves.toEqual(denied);
    expect(list).not.toHaveBeenCalled();
  });

  it.each([
    { code: "INVALID_INPUT", message: "Invalid filter", issues: ["type: Invalid"] },
    { code: "INTERNAL", message: "Unavailable", ref: "abcd1234" },
  ])("preserves the safe service error %j", async (error) => {
    list.mockResolvedValueOnce({ ok: false, error });
    await expect(listModels()).resolves.toEqual({ ok: false, error });
  });

  it("masks unexpected service payloads rather than forwarding them", async () => {
    list.mockResolvedValueOnce({ ok: false, error: { code: "UNEXPECTED", message: "secret" } });
    const result = await listModels();
    expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL", ref: expect.any(String) } });
    expect(JSON.stringify(result)).not.toContain("secret");
  });
});
