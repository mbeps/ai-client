import type { SchedulePreset } from "@/types/lib/workflows/schedule-cron";

/** Props for {@link ScheduleSimpleFields}. */
export interface ScheduleSimpleFieldsProps {
  preset: SchedulePreset;
  onUpdatePreset: (patch: Partial<SchedulePreset>) => void;
  onToggleWeekday: (day: number) => void;
}
