import { describe, expect, it } from "vitest";
import { computeStatCounts, matchesJobFilter } from "@/components/jobs/jobs-filter";
import type { JobItem } from "@/types/jobs";

describe("jobs awaiting approval", () => {
  it("classifies a completed underlying run as running, not completed", () => {
    const job = { status: "COMPLETED", approval: { count: 1 } } as JobItem;
    expect(matchesJobFilter(job, "running", "")).toBe(true);
    expect(matchesJobFilter(job, "completed", "")).toBe(false);
    expect(computeStatCounts([job])).toMatchObject({ running: 1, completed: 0 });
  });
});
