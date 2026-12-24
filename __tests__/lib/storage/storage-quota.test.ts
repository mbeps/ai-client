import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockEnv, mockExecute } = vi.hoisted(() => ({
  mockEnv: { MAX_STORAGE_MB: undefined as number | undefined },
  mockExecute: vi.fn(),
}));

vi.mock("@/config/env", () => ({
  env: mockEnv,
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    execute: mockExecute,
  },
}));

import { isStorageAllowedRoute } from "@/lib/storage/storage-helpers";
import {
  BYTES_PER_MB,
  getGlobalStorageQuota,
  getGlobalStorageUsedBytes,
  getMaxStorageBytes,
  isGlobalStorageFull,
  lockAndCheckGlobalStorage,
  STORAGE_LIMIT_MESSAGE,
} from "@/lib/storage/storage-quota";

describe("storage-quota", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.MAX_STORAGE_MB = undefined;
  });

  describe("getMaxStorageBytes", () => {
    it("returns null when MAX_STORAGE_MB is unset", () => {
      expect(getMaxStorageBytes()).toBeNull();
    });

    it("converts MAX_STORAGE_MB to binary MiB bytes", () => {
      mockEnv.MAX_STORAGE_MB = 10;
      expect(getMaxStorageBytes()).toBe(10 * BYTES_PER_MB);
    });
  });

  describe("getGlobalStorageUsedBytes", () => {
    it("returns summed bigint value as a finite number", async () => {
      mockExecute.mockResolvedValueOnce({ rows: [{ used_bytes: "2048" }] });
      await expect(getGlobalStorageUsedBytes()).resolves.toBe(2048);
      expect(mockExecute).toHaveBeenCalledTimes(1);
    });

    it("returns 0 when query yields empty or non-finite value", async () => {
      mockExecute.mockResolvedValueOnce({ rows: [] });
      await expect(getGlobalStorageUsedBytes()).resolves.toBe(0);

      mockExecute.mockResolvedValueOnce({ rows: [{ used_bytes: "NaN" }] });
      await expect(getGlobalStorageUsedBytes()).resolves.toBe(0);
    });
  });

  describe("getGlobalStorageQuota", () => {
    it("queries usedBytes and returns null maxBytes when unlimited", async () => {
      mockExecute.mockResolvedValueOnce({
        rows: [{ used_bytes: "4096" }],
      });
      const quota = await getGlobalStorageQuota();
      expect(quota).toEqual({
        usedBytes: 4096,
        maxBytes: null,
        percentUsed: 0,
        isFull: false,
      });
      expect(mockExecute).toHaveBeenCalledTimes(1);
    });

    it("computes usage, percentUsed, and isFull when under limit", async () => {
      mockEnv.MAX_STORAGE_MB = 2;
      mockExecute.mockResolvedValueOnce({
        rows: [{ used_bytes: String(BYTES_PER_MB) }],
      });

      const quota = await getGlobalStorageQuota();
      expect(quota).toEqual({
        usedBytes: BYTES_PER_MB,
        maxBytes: 2 * BYTES_PER_MB,
        percentUsed: 50,
        isFull: false,
      });
    });

    it("caps percentUsed at 100 and marks isFull when used >= max", async () => {
      mockEnv.MAX_STORAGE_MB = 1;
      mockExecute.mockResolvedValueOnce({
        rows: [{ used_bytes: String(BYTES_PER_MB * 2) }],
      });

      const quota = await getGlobalStorageQuota();
      expect(quota).toEqual({
        usedBytes: 2 * BYTES_PER_MB,
        maxBytes: BYTES_PER_MB,
        percentUsed: 100,
        isFull: true,
      });
    });

    it("uses explicit executor directly without default cached reader", async () => {
      mockEnv.MAX_STORAGE_MB = 2;
      const customExecute = vi.fn().mockResolvedValueOnce({
        rows: [{ used_bytes: String(BYTES_PER_MB / 2) }],
      });
      const customExecutor = { execute: customExecute } as never;

      const quota = await getGlobalStorageQuota(customExecutor);
      expect(quota).toEqual({
        usedBytes: BYTES_PER_MB / 2,
        maxBytes: 2 * BYTES_PER_MB,
        percentUsed: 25,
        isFull: false,
      });
      expect(customExecute).toHaveBeenCalledTimes(1);
      expect(mockExecute).not.toHaveBeenCalled();
    });
  });

  describe("isGlobalStorageFull", () => {
    it("returns false without querying DB when unlimited", async () => {
      await expect(isGlobalStorageFull()).resolves.toBe(false);
      expect(mockExecute).not.toHaveBeenCalled();
    });

    it("returns true when usage meets or exceeds limit", async () => {
      mockEnv.MAX_STORAGE_MB = 1;
      mockExecute.mockResolvedValueOnce({
        rows: [{ used_bytes: String(BYTES_PER_MB) }],
      });
      await expect(isGlobalStorageFull()).resolves.toBe(true);
    });
  });

  describe("lockAndCheckGlobalStorage", () => {
    it("returns true without locking or querying DB when unlimited", async () => {
      const tx = { execute: vi.fn() } as never;
      await expect(lockAndCheckGlobalStorage(tx, 1024)).resolves.toBe(true);
      expect((tx as { execute: ReturnType<typeof vi.fn> }).execute).not.toHaveBeenCalled();
    });

    it("acquires advisory lock and checks used + incoming <= max", async () => {
      mockEnv.MAX_STORAGE_MB = 1;
      const txExecute = vi
        .fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({
          rows: [{ used_bytes: String(BYTES_PER_MB - 100) }],
        });
      const tx = { execute: txExecute } as never;

      await expect(lockAndCheckGlobalStorage(tx, 100)).resolves.toBe(true);
      expect(txExecute).toHaveBeenCalledTimes(2);

      txExecute
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({
          rows: [{ used_bytes: String(BYTES_PER_MB - 100) }],
        });
      await expect(lockAndCheckGlobalStorage(tx, 101)).resolves.toBe(false);
    });
  });

  describe("isStorageAllowedRoute", () => {
    it("allows storage and profile routes (exact and nested)", () => {
      expect(isStorageAllowedRoute("/settings/storage")).toBe(true);
      expect(isStorageAllowedRoute("/settings/storage/cleanup")).toBe(true);
      expect(isStorageAllowedRoute("/profile")).toBe(true);
      expect(isStorageAllowedRoute("/profile/security")).toBe(true);
    });

    it("blocks non-exempt routes and lookalike prefixes", () => {
      expect(isStorageAllowedRoute("/")).toBe(false);
      expect(isStorageAllowedRoute("/chats/123")).toBe(false);
      expect(isStorageAllowedRoute("/settings/providers")).toBe(false);
      expect(isStorageAllowedRoute("/settings/storage-extra")).toBe(false);
      expect(isStorageAllowedRoute("/profiles")).toBe(false);
    });
  });

  it("exports non-empty STORAGE_LIMIT_MESSAGE", () => {
    expect(STORAGE_LIMIT_MESSAGE.length).toBeGreaterThan(0);
  });
});
