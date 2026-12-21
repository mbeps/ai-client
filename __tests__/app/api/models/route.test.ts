import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/models/route";
import { listModels } from "@/actions/models/list-models";
import { ERROR_CODE } from "@/lib/error/error-code";

vi.mock("@/actions/models/list-models", () => ({
  listModels: vi.fn(),
}));

describe("GET /api/models", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 200 with models and no-store header when listModels succeeds", async () => {
    const models = [{ id: "m-1", modelId: "gpt-4o", label: "GPT-4o" }];
    vi.mocked(listModels).mockResolvedValueOnce({
      ok: true,
      value: models as never,
    });

    const response = await GET();

    expect(listModels).toHaveBeenCalledWith({});
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual(models);
  });

  it("returns 401 when listModels fails with UNAUTHORIZED", async () => {
    vi.mocked(listModels).mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.UNAUTHORIZED, message: "Unauthorized" },
    });

    const response = await GET();

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({
      error: "Unauthorized",
      code: ERROR_CODE.UNAUTHORIZED,
    });
  });

  it("returns 500 when listModels fails with a non-auth error", async () => {
    vi.mocked(listModels).mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "Database error" },
    });

    const response = await GET();

    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({
      error: "Database error",
      code: ERROR_CODE.INTERNAL,
    });
  });
});
