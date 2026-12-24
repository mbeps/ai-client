import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockHeaders, mockGetMaxStorageBytes, mockIsUserStorageFull } =
  vi.hoisted(() => ({
    mockGetSession: vi.fn(),
    mockHeaders: vi.fn().mockResolvedValue(new Headers()),
    mockGetMaxStorageBytes: vi.fn(),
    mockIsUserStorageFull: vi.fn(),
  }));

vi.mock("next/headers", () => ({
  headers: mockHeaders,
}));

vi.mock("@/lib/auth/auth", () => ({
  auth: {
    api: {
      getSession: mockGetSession,
    },
  },
}));

vi.mock("@/lib/storage/storage-quota", () => ({
  getMaxStorageBytes: mockGetMaxStorageBytes,
  isUserStorageFull: mockIsUserStorageFull,
}));

import { isCurrentUserStorageFull } from "@/lib/storage/current-user-storage";

describe("isCurrentUserStorageFull", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetMaxStorageBytes.mockReturnValue(null);
    mockGetSession.mockResolvedValue(null);
    mockIsUserStorageFull.mockResolvedValue(false);
  });

  it("short-circuits without auth or quota checks when unlimited", async () => {
    await expect(isCurrentUserStorageFull()).resolves.toBe(false);
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(mockIsUserStorageFull).not.toHaveBeenCalled();
  });

  it("returns false without checking quota when unauthenticated", async () => {
    mockGetMaxStorageBytes.mockReturnValue(1024 * 1024);
    mockGetSession.mockResolvedValueOnce(null);

    await expect(isCurrentUserStorageFull()).resolves.toBe(false);
    expect(mockGetSession).toHaveBeenCalledTimes(1);
    expect(mockIsUserStorageFull).not.toHaveBeenCalled();
  });

  it("checks storage fullness for the authenticated session user", async () => {
    mockGetMaxStorageBytes.mockReturnValue(1024 * 1024);
    mockGetSession.mockResolvedValueOnce({
      user: { id: "user-session-1" },
    });
    mockIsUserStorageFull.mockResolvedValueOnce(true);

    await expect(isCurrentUserStorageFull()).resolves.toBe(true);
    expect(mockIsUserStorageFull).toHaveBeenCalledWith("user-session-1");
  });
});
