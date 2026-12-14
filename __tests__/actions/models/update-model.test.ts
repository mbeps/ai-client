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
  for (const m of ["update", "set", "where", "returning"]) {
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
import { updateModels } from "@/actions/models/update-model";
import { ERROR_CODE } from "@/lib/error/error-code";

const MODEL_ID_1 = "11111111-1111-4111-8111-111111111111";
const MODEL_ID_2 = "22222222-2222-4222-8222-222222222222";

describe("updateModels action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chainable.update.mockReturnValue(chainable);
    chainable.set.mockReturnValue(chainable);
    chainable.where.mockReturnValue(chainable);
  });

  it("returns empty array if ids list is empty", async () => {
    const res = await updateModels([], { label: "New Label" });
    expect(res).toEqual({ ok: true, value: [] });
  });

  it("returns INVALID_INPUT for non-UUID model ID", async () => {
    const res = await updateModels("not-a-uuid", { label: "New Label" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("returns INVALID_INPUT when batch exceeds 1000 IDs", async () => {
    const ids = Array.from(
      { length: 1001 },
      (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
    );
    const res = await updateModels(ids, { isEnabled: true });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe(ERROR_CODE.INVALID_INPUT);
    }
    expect(chainable.update).not.toHaveBeenCalled();
  });

  it("updates 250 valid UUIDs in a single batch", async () => {
    const ids = Array.from(
      { length: 250 },
      (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
    );
    const updated = ids.map((id) => ({ id, isEnabled: true }));
    chainable.returning.mockResolvedValueOnce(updated);

    const res = await updateModels(ids, { isEnabled: true });
    expect(res).toEqual({ ok: true, value: updated });
    expect(chainable.update).toHaveBeenCalledTimes(1);
  });

  it("throws validation error on invalid input", async () => {
    const res = await updateModels(MODEL_ID_1, { modelType: "invalid-type" as any });
    expect(res.ok).toBe(false);
  });

  it("throws NotFound if no models were updated", async () => {
    chainable.returning.mockResolvedValueOnce([]);

    const res = await updateModels(MODEL_ID_1, { label: "New Label" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.message).toBe("Not Found");
    }
  });

  it("updates single model successfully with partial fields", async () => {
    const updated = [{ id: MODEL_ID_1, label: "New Label" }];
    chainable.returning.mockResolvedValueOnce(updated);

    const res = await updateModels(MODEL_ID_1, { label: "New Label" });
    expect(res).toEqual({ ok: true, value: updated });
    expect(chainable.set).toHaveBeenCalledWith(
      expect.not.objectContaining({ contextWindow: undefined }),
    );
    expect(chainable.set).toHaveBeenCalled();
    expect(chainable.where).toHaveBeenCalled();
  });

  it("updates multiple models with all fields defined", async () => {
    const updated = [
      { id: MODEL_ID_1, label: "All Fields" },
      { id: MODEL_ID_2, label: "All Fields" },
    ];
    chainable.returning.mockResolvedValueOnce(updated);

    const res = await updateModels([MODEL_ID_1, MODEL_ID_2], {
      label: "All Fields",
      modelType: "both",
      contextWindow: 128000,
      embeddingDimensions: 1536,
      capTools: true,
      capVision: true,
      capReasoning: true,
      capStructuredOutput: true,
      isEnabled: false,
    });

    expect(res).toEqual({ ok: true, value: updated });
    expect(chainable.set).toHaveBeenCalled();
    expect(chainable.where).toHaveBeenCalled();
  });

  it("updates model with individual optional fields", async () => {
    const updated = [{ id: MODEL_ID_1 }];
    chainable.returning.mockResolvedValue(updated);

    await updateModels(MODEL_ID_1, { label: "Custom Label" });
    await updateModels(MODEL_ID_1, { modelType: "chat" });
    await updateModels(MODEL_ID_1, { contextWindow: 4096 });
    await updateModels(MODEL_ID_1, { embeddingDimensions: 768 });
    await updateModels(MODEL_ID_1, { embeddingDimensions: null });
    await updateModels(MODEL_ID_1, { capTools: true });
    await updateModels(MODEL_ID_1, { capTools: false });
    await updateModels(MODEL_ID_1, { capVision: true });
    await updateModels(MODEL_ID_1, { capVision: false });
    await updateModels(MODEL_ID_1, { capReasoning: true });
    await updateModels(MODEL_ID_1, { capReasoning: false });
    await updateModels(MODEL_ID_1, { capStructuredOutput: true });
    await updateModels(MODEL_ID_1, { capStructuredOutput: false });
    await updateModels(MODEL_ID_1, { reasoningEffortFormat: "openai" });
    await updateModels(MODEL_ID_1, { modelOptions: { temperature: 0.7 } });
    await updateModels(MODEL_ID_1, { modelOptions: null });
    await updateModels(MODEL_ID_1, { isEnabled: true });
    await updateModels(MODEL_ID_1, { isEnabled: false });
    await updateModels([MODEL_ID_1], { label: "Single Array" });

    expect(chainable.set).toHaveBeenCalledTimes(19);
  });
});
