/**
 * Supported simple schedule presets exposed in the Schedule Trigger UI.
 */
export type ScheduleFrequency =
  | "hourly"
  | "daily"
  | "weekdays"
  | "weekly"
  | "monthly";

/**
 * Structured representation of a simple UI schedule preset.
 */
export interface SchedulePreset {
  frequency: ScheduleFrequency;
  minute: number;
  hour: number;
  daysOfWeek: number[];
  dayOfMonth: number;
}
