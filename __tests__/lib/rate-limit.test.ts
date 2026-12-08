import { beforeEach, describe, expect, it, vi } from "vitest";

describe("checkRateLimit", () => {
  let checkRateLimit: typeof import("@/lib/rate-limit").checkRateLimit;

  beforeEach(async () => {
    vi.resetModules();
    ({ checkRateLimit } = await import("@/lib/rate-limit"));
  });

  it("allows requests under the limit", () => {
    for (let i = 0; i < 4; i++) {
      const result = checkRateLimit("k1", 5);
      expect(result.allowed).toBe(true);
      expect(result.retryAfterSeconds).toBe(0);
    }
  });

  it("blocks requests over the limit", () => {
    for (let i = 0; i < 5; i++) checkRateLimit("k2", 5);
    const result = checkRateLimit("k2", 5);
    expect(result.allowed).toBe(false);
  });

  it("prunes timestamps older than 60s so the window slides", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      for (let i = 0; i < 5; i++) checkRateLimit("k3", 5);
      // Advance past the window: all old timestamps expire
      vi.setSystemTime(61_000);
      const result = checkRateLimit("k3", 5);
      expect(result.allowed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns retryAfterSeconds > 0 when blocked", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      for (let i = 0; i < 3; i++) checkRateLimit("k4", 3);
      vi.setSystemTime(10_000);
      const result = checkRateLimit("k4", 3);
      expect(result.allowed).toBe(false);
      // Oldest timestamp at t=0 expires at t=60 → retry after ~50s
      expect(result.retryAfterSeconds).toBeGreaterThan(0);
      expect(result.retryAfterSeconds).toBeLessThanOrEqual(60);
    } finally {
      vi.useRealTimers();
    }
  });

  it("tracks keys independently", () => {
    for (let i = 0; i < 5; i++) checkRateLimit("k5", 5);
    expect(checkRateLimit("k5", 5).allowed).toBe(false);
    expect(checkRateLimit("k6", 5).allowed).toBe(true);
  });

  it("deletes the Map entry when all timestamps expire (no stale keys)", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      checkRateLimit("k7", 5);
      const { windows } = await import("@/lib/rate-limit");
      expect(windows.has("k7")).toBe(true);
      vi.setSystemTime(61_000);
      checkRateLimit("k7", 5);
      // Entry was pruned to empty and deleted, then re-created with one fresh hit
      expect(windows.get("k7")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("handles limitPerMinute = 0 where timestamps is empty", () => {
    const result = checkRateLimit("k8", 0);
    expect(result.allowed).toBe(false);
    expect(result.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("evicts expired and oldest keys when exceeding MAX_KEYS ceiling (10,000)", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      const { windows } = await import("@/lib/rate-limit");
      // Seed 9,999 stale keys at t=0 and 1 partially-expired key
      for (let i = 0; i < 9_999; i++) {
        windows.set(`stale-${i}`, [0]);
      }
      windows.set("partial-0", [0, 61_000]);
      // Advance past window so stale keys are expired
      vi.setSystemTime(61_000);
      checkRateLimit("fresh-1", 5);
      expect(windows.size).toBe(2);
      expect(windows.has("fresh-1")).toBe(true);
      expect(windows.get("partial-0")).toEqual([61_000]);

      // Now seed 10,000 active keys at t=61_000
      for (let i = 0; i < 10_000; i++) {
        windows.set(`active-${i}`, [61_000]);
      }
      checkRateLimit("fresh-2", 5);
      expect(windows.size).toBeLessThanOrEqual(10_000);
      expect(windows.has("fresh-2")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("batch-evicts to 90% on sweep and uses O(1) eviction for 12,000 active keys within cooldown", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      const { windows } = await import("@/lib/rate-limit");
      for (let i = 0; i < 10_000; i++) {
        windows.set(`active-${i}`, [0]);
      }

      // First overflow at t=1_000 triggers sweep + batch-evict to 9,000, then inserts -> 9,001
      vi.setSystemTime(1_000);
      checkRateLimit("overflow-0", 5);
      expect(windows.size).toBe(9_001);

      // Insert 1,999 more keys within WINDOW_MS / 2 (30_000ms) -> 12,000 total keys inserted
      for (let i = 1; i < 2_000; i++) {
        checkRateLimit(`overflow-${i}`, 5);
        expect(windows.size).toBeLessThanOrEqual(10_000);
      }

      expect(windows.size).toBe(10_000);
      expect(windows.has("overflow-1999")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
