import { describe, expect, it } from "vitest";
import { formatDuration } from "@/lib/chat/format-duration";

describe("formatDuration", () => {
  it("formats sub-second durations in milliseconds", () => {
    expect(formatDuration(0)).toBe("0ms");
    expect(formatDuration(450)).toBe("450ms");
    expect(formatDuration(999)).toBe("999ms");
  });

  it("formats durations under 60 seconds with one decimal place", () => {
    expect(formatDuration(1000)).toBe("1.0s");
    expect(formatDuration(1234)).toBe("1.2s");
    expect(formatDuration(59900)).toBe("59.9s");
  });

  it("formats durations of 60 seconds or more as minutes and seconds", () => {
    expect(formatDuration(60000)).toBe("1m 0.0s");
    expect(formatDuration(65000)).toBe("1m 5.0s");
    expect(formatDuration(125400)).toBe("2m 5.4s");
  });
});
