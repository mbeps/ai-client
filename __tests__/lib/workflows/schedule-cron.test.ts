import { describe, expect, it } from "vitest";
import {
  buildCronFromPreset,
  computeNextRunAt,
  describeSchedule,
  isValidCronExpression,
  isValidTimeZone,
  parsePresetFromCron,
} from "@/lib/workflows/schedule-cron";

describe("schedule-cron", () => {
  describe("isValidTimeZone", () => {
    it("accepts valid IANA timezones", () => {
      expect(isValidTimeZone("UTC")).toBe(true);
      expect(isValidTimeZone("America/New_York")).toBe(true);
      expect(isValidTimeZone(" Europe/London ")).toBe(true);
    });

    it("rejects empty and invalid timezones", () => {
      expect(isValidTimeZone("")).toBe(false);
      expect(isValidTimeZone("   ")).toBe(false);
      expect(isValidTimeZone("Mars/Olympus_Mons")).toBe(false);
    });
  });

  describe("isValidCronExpression", () => {
    it("accepts valid 5-field cron expressions", () => {
      expect(isValidCronExpression("* * * * *")).toBe(true);
      expect(isValidCronExpression("0 9 * * 1-5")).toBe(true);
      expect(isValidCronExpression(" 15 18 1 * * ")).toBe(true);
      expect(isValidCronExpression("*/15 * * * *")).toBe(true);
    });

    it("rejects empty, invalid, unsatisfiable, and 6/7-field cron expressions", () => {
      expect(isValidCronExpression("")).toBe(false);
      expect(isValidCronExpression("   ")).toBe(false);
      expect(isValidCronExpression("0 0 9 * * *")).toBe(false);
      expect(isValidCronExpression("0 0 9 * * * 2026")).toBe(false);
      expect(isValidCronExpression("99 * * * *")).toBe(false);
      expect(isValidCronExpression("not a cron")).toBe(false);
      expect(isValidCronExpression("0 9 31 2 *")).toBe(false);
    });
  });

  describe("computeNextRunAt", () => {
    it("computes the next tick strictly after the provided date", () => {
      const after = new Date("2026-06-01T09:00:00.000Z");
      const next = computeNextRunAt("0 9 * * *", "UTC", after);
      expect(next?.toISOString()).toBe("2026-06-02T09:00:00.000Z");
    });

    it("defaults after parameter to now", () => {
      const before = Date.now();
      const next = computeNextRunAt("* * * * *", "UTC");
      expect(next).toBeInstanceOf(Date);
      expect(next!.getTime()).toBeGreaterThan(before);
    });

    it("handles DST spring-forward and fall-back transitions accurately", () => {
      // America/New_York springs forward on 2026-03-08 (EST -5 -> EDT -4)
      const spring = computeNextRunAt(
        "0 9 * * 1-5",
        "America/New_York",
        new Date("2026-03-08T06:00:00.000Z"),
      );
      expect(spring?.toISOString()).toBe("2026-03-09T13:00:00.000Z");

      // America/New_York falls back on 2026-11-01 (EDT -4 -> EST -5)
      const fall = computeNextRunAt(
        "0 9 * * 1-5",
        "America/New_York",
        new Date("2026-11-01T06:00:00.000Z"),
      );
      expect(fall?.toISOString()).toBe("2026-11-02T14:00:00.000Z");
    });

    it("returns null for invalid expression or timezone", () => {
      expect(computeNextRunAt("99 * * * *", "UTC")).toBeNull();
      expect(computeNextRunAt("0 9 * * *", "Invalid/Zone")).toBeNull();
    });

    it("returns null when expression has no future run", () => {
      // Feb 31 never occurs
      expect(
        computeNextRunAt("0 9 31 2 *", "UTC", new Date("2026-01-01T00:00:00Z")),
      ).toBeNull();
    });
  });

  describe("buildCronFromPreset and parsePresetFromCron", () => {
    it("round-trips hourly, daily, weekdays, weekly, and monthly presets", () => {
      const hourly = buildCronFromPreset({
        frequency: "hourly",
        minute: 15,
        hour: 9,
        daysOfWeek: [1],
        dayOfMonth: 1,
      });
      expect(hourly).toBe("15 * * * *");
      expect(parsePresetFromCron(hourly)).toEqual({
        frequency: "hourly",
        minute: 15,
        hour: 9,
        daysOfWeek: [1],
        dayOfMonth: 1,
      });

      const daily = buildCronFromPreset({
        frequency: "daily",
        minute: 30,
        hour: 18,
        daysOfWeek: [1],
        dayOfMonth: 1,
      });
      expect(daily).toBe("30 18 * * *");
      expect(parsePresetFromCron(daily)?.frequency).toBe("daily");

      const weekdays = buildCronFromPreset({
        frequency: "weekdays",
        minute: 0,
        hour: 9,
        daysOfWeek: [1, 2, 3, 4, 5],
        dayOfMonth: 1,
      });
      expect(weekdays).toBe("0 9 * * 1-5");
      expect(parsePresetFromCron(weekdays)?.frequency).toBe("weekdays");

      const weekly = buildCronFromPreset({
        frequency: "weekly",
        minute: 45,
        hour: 12,
        daysOfWeek: [5, 1, 5, 9],
        dayOfMonth: 1,
      });
      expect(weekly).toBe("45 12 * * 1,5");
      expect(parsePresetFromCron(weekly)).toEqual({
        frequency: "weekly",
        minute: 45,
        hour: 12,
        daysOfWeek: [1, 5],
        dayOfMonth: 1,
      });

      const monthly = buildCronFromPreset({
        frequency: "monthly",
        minute: 5,
        hour: 0,
        daysOfWeek: [1],
        dayOfMonth: 28,
      });
      expect(monthly).toBe("5 0 28 * *");
      expect(parsePresetFromCron(monthly)).toEqual({
        frequency: "monthly",
        minute: 5,
        hour: 0,
        daysOfWeek: [1],
        dayOfMonth: 28,
      });
    });

    it("clamps out-of-range preset values and defaults empty weekly days to Monday", () => {
      expect(
        buildCronFromPreset({
          frequency: "weekly",
          minute: -5,
          hour: 25,
          daysOfWeek: [],
          dayOfMonth: 1,
        }),
      ).toBe("0 23 * * 1");

      expect(
        buildCronFromPreset({
          frequency: "monthly",
          minute: 70,
          hour: -1,
          daysOfWeek: [1],
          dayOfMonth: 35,
        }),
      ).toBe("59 0 28 * *");
    });

    it("normalizes Sunday digit 7 to 0 in weekly presets", () => {
      expect(parsePresetFromCron("0 9 * * 7")).toEqual({
        frequency: "weekly",
        minute: 0,
        hour: 9,
        daysOfWeek: [0],
        dayOfMonth: 1,
      });
      expect(parsePresetFromCron("0 9 * * 1,7")).toEqual({
        frequency: "weekly",
        minute: 0,
        hour: 9,
        daysOfWeek: [0, 1],
        dayOfMonth: 1,
      });
    });

    it("returns null when cron does not match a simple preset", () => {
      expect(parsePresetFromCron("0 9 * *")).toBeNull();
      expect(parsePresetFromCron("0 9 * 1 *")).toBeNull();
      expect(parsePresetFromCron("*/5 * * * *")).toBeNull();
      expect(parsePresetFromCron("0 */2 * * *")).toBeNull();
      expect(parsePresetFromCron("0 9 * * 9")).toBeNull();
      expect(parsePresetFromCron("0 9 * * MON")).toBeNull();
      expect(parsePresetFromCron("0 9 30 * *")).toBeNull();
      expect(parsePresetFromCron("0 9 1 * 1")).toBeNull();
    });
  });

  describe("describeSchedule", () => {
    it("describes common patterns in plain English", () => {
      expect(describeSchedule("* * * * *")).toBe("Every minute");
      expect(describeSchedule("0 * * * *")).toBe("Every hour");
      expect(describeSchedule("15 * * * *")).toBe("Every hour at :15");
      expect(describeSchedule("0 0 * * *")).toBe("Every day at 12:00 AM");
      expect(describeSchedule("30 18 * * *")).toBe("Every day at 6:30 PM");
      expect(describeSchedule("0 9 * * 1-5")).toBe("Every weekday at 9:00 AM");
      expect(describeSchedule("0 12 * * 1,3,5")).toBe(
        "Every Mon, Wed, Fri at 12:00 PM",
      );
      expect(describeSchedule("5 14 10 * *")).toBe(
        "Monthly on day 10 at 2:05 PM",
      );
    });

    it("falls back to raw cron expression for arbitrary patterns", () => {
      expect(describeSchedule("*/15 9-17 * * 1-5")).toBe("*/15 9-17 * * 1-5");
    });
  });
});
