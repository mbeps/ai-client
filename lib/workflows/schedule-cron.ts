import { Cron } from "croner";
import type {
  ScheduleFrequency,
  SchedulePreset,
} from "@/types/lib/workflows/schedule-cron";

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MAX_CRON_FIELDS = 5;

/** Zero-pads a numeric value to two digits. */
function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Formats an hour and minute in 12-hour clock notation with AM/PM suffix. */
function formatTime12Hour(hour: number, minute: number): string {
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${pad2(minute)} ${suffix}`;
}

/** Returns `true` if `raw` is a base-10 integer string within `[min, max]`. */
function isIntegerInRange(raw: string, min: number, max: number): boolean {
  if (!/^\d+$/.test(raw)) return false;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max;
}

/** Deduplicates and sorts numeric day-of-week values into ascending order. */
function normalizeDaysOfWeek(days: number[]): number[] {
  const unique = new Set<number>();
  for (const day of days) {
    if (Number.isInteger(day) && day >= 0 && day <= 6) {
      unique.add(day);
    }
  }
  return [...unique].sort((a, b) => a - b);
}

/**
 * Checks whether a string is a valid IANA timezone identifier.
 */
export function isValidTimeZone(tz: string): boolean {
  const trimmed = tz.trim();
  if (!trimmed) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

/** Parses a cron day-of-week field into normalized day numbers, or `null` if unsupported. */
function parseWeeklyDays(dowRaw: string): number[] | null {
  if (!/^\d+(,\d+)*$/.test(dowRaw)) return null;
  const parts = dowRaw.split(",");
  const normalized: number[] = [];
  for (const part of parts) {
    if (!isIntegerInRange(part, 0, 7)) return null;
    normalized.push(part === "7" ? 0 : Number(part));
  }
  return normalizeDaysOfWeek(normalized);
}

/** Constructs a normalized schedule preset object from a cron configuration. */
function makePreset(
  frequency: ScheduleFrequency,
  minute: number,
  overrides: Partial<
    Pick<SchedulePreset, "hour" | "daysOfWeek" | "dayOfMonth">
  > = {},
): SchedulePreset {
  return {
    frequency,
    minute,
    hour: overrides.hour ?? 9,
    daysOfWeek: overrides.daysOfWeek ?? [1],
    dayOfMonth: overrides.dayOfMonth ?? 1,
  };
}

/** Attempts to instantiate a `Cron` parser, returning `null` if the expression or timezone is invalid. */
function tryCreateCron(expr: string, timezone?: string): Cron | null {
  const trimmed = expr.trim();
  if (!trimmed || trimmed.split(/\s+/).length !== MAX_CRON_FIELDS) {
    return null;
  }
  try {
    return new Cron(trimmed, {
      ...(timezone ? { timezone } : {}),
      paused: true,
    });
  } catch {
    return null;
  }
}

/**
 * Validates a standard 5-field cron expression (rejects 6/7-field second-precision
 * crons and unsatisfiable dates such as Feb 31).
 */
export function isValidCronExpression(expr: string): boolean {
  const job = tryCreateCron(expr);
  return job !== null && job.nextRun() !== null;
}

/**
 * Computes the next scheduled UTC Date strictly after `after` in the given IANA timezone.
 * Returns `null` if the expression or timezone is invalid or has no future tick.
 */
export function computeNextRunAt(
  cronExpression: string,
  timezone: string,
  after: Date = new Date(),
): Date | null {
  if (!isValidTimeZone(timezone)) return null;
  const job = tryCreateCron(cronExpression, timezone.trim());
  return job ? (job.nextRun(after) ?? null) : null;
}

/**
 * Compiles a simple UI schedule preset into a standard 5-field cron expression.
 */
export function buildCronFromPreset(preset: SchedulePreset): string {
  const minute = Math.min(59, Math.max(0, Math.trunc(preset.minute)));
  const hour = Math.min(23, Math.max(0, Math.trunc(preset.hour)));

  switch (preset.frequency) {
    case "hourly":
      return `${minute} * * * *`;
    case "daily":
      return `${minute} ${hour} * * *`;
    case "weekdays":
      return `${minute} ${hour} * * 1-5`;
    case "weekly": {
      const days = normalizeDaysOfWeek(preset.daysOfWeek);
      const dayField = days.length > 0 ? days.join(",") : "1";
      return `${minute} ${hour} * * ${dayField}`;
    }
    case "monthly": {
      const dayOfMonth = Math.min(
        28,
        Math.max(1, Math.trunc(preset.dayOfMonth)),
      );
      return `${minute} ${hour} ${dayOfMonth} * *`;
    }
  }
}

/**
 * Parses a standard 5-field cron expression back into a simple UI preset when it matches
 * one of the supported patterns. Returns `null` for arbitrary custom expressions.
 */
export function parsePresetFromCron(expr: string): SchedulePreset | null {
  const trimmed = expr.trim();
  const fields = trimmed.split(/\s+/);
  if (fields.length !== MAX_CRON_FIELDS) return null;

  const [minuteRaw, hourRaw, domRaw, monthRaw, dowRaw] = fields;
  if (monthRaw !== "*" || !isIntegerInRange(minuteRaw, 0, 59)) return null;
  const minute = Number(minuteRaw);

  if (hourRaw === "*" && domRaw === "*" && dowRaw === "*") {
    return makePreset("hourly", minute);
  }

  if (!isIntegerInRange(hourRaw, 0, 23)) return null;
  const hour = Number(hourRaw);

  if (domRaw === "*" && dowRaw === "*") {
    return makePreset("daily", minute, { hour });
  }

  if (domRaw === "*" && dowRaw === "1-5") {
    return makePreset("weekdays", minute, {
      hour,
      daysOfWeek: [1, 2, 3, 4, 5],
    });
  }

  if (domRaw === "*") {
    const daysOfWeek = parseWeeklyDays(dowRaw);
    if (daysOfWeek) {
      return makePreset("weekly", minute, { hour, daysOfWeek });
    }
  }

  if (dowRaw === "*" && isIntegerInRange(domRaw, 1, 28)) {
    return makePreset("monthly", minute, {
      hour,
      dayOfMonth: Number(domRaw),
    });
  }

  return null;
}

/**
 * Formats a 5-field cron expression into a plain-English summary for common patterns,
 * falling back to the raw expression for arbitrary crons.
 */
export function describeSchedule(cronExpression: string): string {
  const trimmed = cronExpression.trim();
  if (trimmed === "* * * * *") return "Every minute";

  const preset = parsePresetFromCron(trimmed);
  if (!preset) return trimmed;

  switch (preset.frequency) {
    case "hourly":
      return preset.minute === 0
        ? "Every hour"
        : `Every hour at :${pad2(preset.minute)}`;
    case "daily":
      return `Every day at ${formatTime12Hour(preset.hour, preset.minute)}`;
    case "weekdays":
      return `Every weekday at ${formatTime12Hour(preset.hour, preset.minute)}`;
    case "weekly": {
      const labels = preset.daysOfWeek
        .map((day) => WEEKDAY_LABELS[day])
        .join(", ");
      return `Every ${labels} at ${formatTime12Hour(preset.hour, preset.minute)}`;
    }
    case "monthly":
      return `Monthly on day ${preset.dayOfMonth} at ${formatTime12Hour(preset.hour, preset.minute)}`;
  }
}
