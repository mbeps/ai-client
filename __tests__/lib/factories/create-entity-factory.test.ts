import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { ProviderNotConfiguredError } from "@/lib/error/provider-not-configured-error";

const mockRequireSession = vi.hoisted(() => vi.fn());
const mockReturning = vi.hoisted(() => vi.fn());
const mockValues = vi.hoisted(() => vi.fn(() => ({ returning: mockReturning })));
const mockInsert = vi.hoisted(() => vi.fn(() => ({ values: mockValues })));

vi.mock("@/lib/auth/require-session", () => ({
  requireSession: mockRequireSession,
}));

vi.mock("@/drizzle/db", () => ({
  db: { insert: mockInsert },
}));

import { createEntityFactory } from "@/lib/factories/create-entity-factory";

describe("createEntityFactory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireSession.mockResolvedValue({ user: { id: "user-1" } });
    mockReturning.mockResolvedValue([{ id: "row-1", name: "Test" }]);
  });

  it("returns domain AppError from beforeValidate AppException instead of masking as INTERNAL", async () => {
    const action = createEntityFactory({
      table: { id: {}, userId: {} } as any,
      schema: z.object({ name: z.string().min(1) }),
      beforeValidate: async () => {
        throw new ProviderNotConfiguredError("No embedding provider configured");
      },
    });

    const result = await action({ name: "My KB" });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.PROVIDER_NOT_CONFIGURED);
      expect(result.error.message).toBe("No embedding provider configured");
    }
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns explicit AppException errors (e.g., PROVIDER_KEY_CORRUPTED) from beforeValidate", async () => {
    const action = createEntityFactory({
      table: { id: {}, userId: {} } as any,
      schema: z.object({ name: z.string().min(1) }),
      beforeValidate: async () => {
        throw new AppException({
          code: ERROR_CODE.PROVIDER_KEY_CORRUPTED,
          message: "API key cannot be decrypted",
        });
      },
    });

    const result = await action({ name: "My KB" });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.PROVIDER_KEY_CORRUPTED);
      expect(result.error.message).toBe("API key cannot be decrypted");
    }
    expect(mockInsert).not.toHaveBeenCalled();
  });
});
