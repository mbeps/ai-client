import { describe, expect, it } from "vitest";
import {
  formatFileSize,
  formatStorageTotal,
} from "@/lib/utils/format-file-size";

describe("formatFileSize", () => {
  it("returns null for missing, zero, negative, or non-finite values", () => {
    expect(formatFileSize(undefined)).toBeNull();
    expect(formatFileSize(0)).toBeNull();
    expect(formatFileSize(-128)).toBeNull();
    expect(formatFileSize(Number.NaN)).toBeNull();
    expect(formatFileSize(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("formats bytes, kilobytes, megabytes, and gigabytes", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(2 * 1024 * 1024)).toBe("2.0 MB");
    expect(formatFileSize(1.5 * 1024 * 1024 * 1024)).toBe("1.5 GB");
  });
});

describe("formatStorageTotal", () => {
  it("returns '0 B' for empty or invalid totals", () => {
    expect(formatStorageTotal(0)).toBe("0 B");
    expect(formatStorageTotal(-5)).toBe("0 B");
  });

  it("delegates positive values to formatFileSize", () => {
    expect(formatStorageTotal(2048)).toBe("2.0 KB");
  });
});
