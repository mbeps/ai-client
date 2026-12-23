"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  ScheduleFrequency,
  SchedulePreset,
} from "@/lib/workflows/schedule-cron";

const WEEKDAY_OPTIONS = [
  { value: 0, label: "Su" },
  { value: 1, label: "Mo" },
  { value: 2, label: "Tu" },
  { value: 3, label: "We" },
  { value: 4, label: "Th" },
  { value: 5, label: "Fr" },
  { value: 6, label: "Sa" },
];

function formatTimeValue(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Props for {@link ScheduleSimpleFields}. */
export interface ScheduleSimpleFieldsProps {
  preset: SchedulePreset;
  onUpdatePreset: (patch: Partial<SchedulePreset>) => void;
  onToggleWeekday: (day: number) => void;
}

/**
 * Simple-mode frequency, time, weekday, and day-of-month fields for `ScheduleTriggerConfig`.
 */
export function ScheduleSimpleFields({
  preset,
  onUpdatePreset,
  onToggleWeekday,
}: ScheduleSimpleFieldsProps) {
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="schedule-frequency">Frequency</Label>
        <Select
          value={preset.frequency}
          onValueChange={(value) =>
            onUpdatePreset({ frequency: value as ScheduleFrequency })
          }
        >
          <SelectTrigger id="schedule-frequency" className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="hourly">Every hour</SelectItem>
            <SelectItem value="daily">Every day</SelectItem>
            <SelectItem value="weekdays">Weekdays (Mon–Fri)</SelectItem>
            <SelectItem value="weekly">Weekly</SelectItem>
            <SelectItem value="monthly">Monthly</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {preset.frequency === "hourly" ? (
        <div className="space-y-1.5">
          <Label htmlFor="schedule-minute">Minute of hour (0–59)</Label>
          <Input
            id="schedule-minute"
            type="number"
            min={0}
            max={59}
            value={preset.minute}
            onChange={(e) =>
              onUpdatePreset({ minute: Number(e.target.value) || 0 })
            }
            className="h-8 text-xs"
          />
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="schedule-time">Time</Label>
          <Input
            id="schedule-time"
            type="time"
            value={formatTimeValue(preset.hour, preset.minute)}
            onChange={(e) => {
              const [h, m] = e.target.value.split(":").map(Number);
              if (Number.isFinite(h) && Number.isFinite(m)) {
                onUpdatePreset({ hour: h, minute: m });
              }
            }}
            className="h-8 text-xs"
          />
        </div>
      )}

      {preset.frequency === "weekly" && (
        <div className="space-y-1.5">
          <Label>Days</Label>
          <div className="flex flex-wrap gap-1">
            {WEEKDAY_OPTIONS.map((opt) => {
              const active = preset.daysOfWeek.includes(opt.value);
              return (
                <Button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  variant={active ? "default" : "outline"}
                  size="sm"
                  className="h-7 w-8 px-0 text-[11px]"
                  onClick={() => onToggleWeekday(opt.value)}
                >
                  {opt.label}
                </Button>
              );
            })}
          </div>
        </div>
      )}

      {preset.frequency === "monthly" && (
        <div className="space-y-1.5">
          <Label htmlFor="schedule-dom">Day of month (1–28)</Label>
          <Input
            id="schedule-dom"
            type="number"
            min={1}
            max={28}
            value={preset.dayOfMonth}
            onChange={(e) =>
              onUpdatePreset({ dayOfMonth: Number(e.target.value) || 1 })
            }
            className="h-8 text-xs"
          />
        </div>
      )}
    </div>
  );
}
