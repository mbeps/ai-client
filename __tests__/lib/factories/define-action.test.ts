import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { defineAction } from "@/lib/factories/define-action";
import { fail } from "@/lib/result/fail";
import { ok } from "@/lib/result/ok";

const { mockIsCurrentUserStorageFull } = vi.hoisted(() => ({
  mockIsCurrentUserStorageFull: vi
    .fn<() => Promise<boolean>>()
    .mockResolvedValue(false),
}));

vi.mock("@/lib/storage/current-user-storage", () => ({
  isCurrentUserStorageFull: mockIsCurrentUserStorageFull,
}));

vi.mock("@/lib/storage/storage-quota", () => ({
  STORAGE_LIMIT_MESSAGE:
    "Storage limit reached. Free up space in Settings > Storage.",
}));

describe("defineAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsCurrentUserStorageFull.mockResolvedValue(false);
  });
  it("uses a fallback for a Zod error with no issues", async () => {
    const action = defineAction(async () => { throw new z.ZodError([]); });
    expect(await action()).toMatchObject({ ok: false, error: { code: ERROR_CODE.INVALID_INPUT, message: "Invalid input" } });
  });
  it("passes through successful Result values", async () => {
    const action = defineAction(async (id: string) => {
      return ok({ id, title: "Chat" });
    });

    const result = await action("chat_123");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({ id: "chat_123", title: "Chat" });
    }
  });

  it("passes through handled failure Result values", async () => {
    const action = defineAction(async () => {
      return fail({ code: ERROR_CODE.NOT_FOUND, message: "Not Found" });
    });

    const result = await action();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.NOT_FOUND);
      expect(result.error.message).toBe("Not Found");
    }
  });

  it("converts AppException with UNAUTHORIZED to fail Result without internal error logging", async () => {
    const action = defineAction(async () => {
      throw new AppException({
        code: ERROR_CODE.UNAUTHORIZED,
        message: "Unauthorized",
      });
    });

    const result = await action();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.UNAUTHORIZED);
      expect(result.error.message).toBe("Unauthorized");
    }
  });

  it("converts unhandled Error throws to INTERNAL with a ref", async () => {
    const action = defineAction(async () => {
      throw new Error("Database connection dropped unexpectedly");
    });

    const result = await action();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.INTERNAL);
      expect(result.error.message).toContain("Something went wrong");
      expect((result.error as any).ref).toBeDefined();
    }

    const actionNoStack = defineAction(async () => {
      const err = new Error("No stack");
      delete (err as any).stack;
      throw err;
    });
    const resultNoStack = await actionNoStack();
    expect(resultNoStack.ok).toBe(false);

    const actionStringThrow = defineAction(async () => {
      throw "primitive throw";
    });
    const resultString = await actionStringThrow();
    expect(resultString.ok).toBe(false);
  });

  it("logs and converts stray unconverted AppException to INTERNAL", async () => {
    const action = defineAction(async () => {
      throw new AppException({
        code: ERROR_CODE.CONFLICT,
        message: "Unconverted conflict",
      });
    });

    const result = await action();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.INTERNAL);
      expect((result.error as any).ref).toBeDefined();
    }
  });

  it("rethrows Next navigation control-flow errors (NEXT_REDIRECT / NEXT_NOT_FOUND)", async () => {
    const nextDigestError = new Error("NEXT_REDIRECT");
    (nextDigestError as any).digest = "NEXT_REDIRECT;replace;/login;307;";

    const action = defineAction(async () => {
      throw nextDigestError;
    });

    await expect(action()).rejects.toThrow("NEXT_REDIRECT");
  });

  it("maps ZodError to INVALID_INPUT with issues", async () => {
    const schema = z.object({ name: z.string().min(1, "Name is required") });
    const action = defineAction(async (input: unknown) => {
      schema.parse(input);
      return ok(true);
    });

    const result = await action({ name: "" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.INVALID_INPUT);
      expect(result.error.message).toBe("Name is required");
      expect((result.error as any).issues).toEqual(["name: Name is required"]);
    }
  });

  it("maps Postgres 23505 unique constraint errors (direct or via cause.code) to CONFLICT", async () => {
    const directAction = defineAction(async () => {
      const err = new Error("duplicate key") as Error & { code: string };
      err.code = "23505";
      throw err;
    });

    const directResult = await directAction();
    expect(directResult.ok).toBe(false);
    if (!directResult.ok) {
      expect(directResult.error.code).toBe(ERROR_CODE.CONFLICT);
    }

    const causeAction = defineAction(async () => {
      const err = new Error("wrapper") as Error & { cause: { code: string } };
      err.cause = { code: "23505" };
      throw err;
    });

    const causeResult = await causeAction();
    expect(causeResult.ok).toBe(false);
    if (!causeResult.ok) {
      expect(causeResult.error.code).toBe(ERROR_CODE.CONFLICT);
    }
  });

  it("blocks actions with STORAGE_LIMIT_EXCEEDED by default when user storage is full", async () => {
    mockIsCurrentUserStorageFull.mockResolvedValueOnce(true);
    const handler = vi.fn(async () => ok(true));
    const action = defineAction(handler);

    const result = await action();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(ERROR_CODE.STORAGE_LIMIT_EXCEEDED);
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("bypasses storage check when allowWhenStorageFull is true", async () => {
    mockIsCurrentUserStorageFull.mockResolvedValue(true);
    const handler = vi.fn(async () => ok("allowed"));
    const action = defineAction(handler, { allowWhenStorageFull: true });

    const result = await action();
    expect(result).toEqual({ ok: true, value: "allowed" });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(mockIsCurrentUserStorageFull).not.toHaveBeenCalled();
  });
});
