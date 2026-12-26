"use client";

import { useMemo, useState } from "react";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ScheduleSimpleFields } from "@/components/workflows/canvas/config-sections/schedule-simple-fields";
import {
  buildCronFromPreset,
  computeNextRunAt,
  describeSchedule,
  isValidCronExpression,
  isValidTimeZone,
  parsePresetFromCron,
} from "@/lib/workflows/schedule-cron";
import type { ScheduleTriggerConfigProps } from "@/types/components/workflows/canvas/config-sections/schedule-trigger-config";
import type { SchedulePreset } from "@/types/lib/workflows/schedule-cron";

const DEFAULT_PRESET: SchedulePreset = {
  frequency: "daily",
  minute: 0,
  hour: 9,
  daysOfWeek: [1],
  dayOfMonth: 1,
};

const COMMON_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

/**
 * Returns the selectable IANA timezone list, ensuring the current timezone is always included.
 */
function getTimeZoneOptions(currentTz: string): string[] {
  const options = new Set<string>(COMMON_TIMEZONES);
  if (currentTz.trim()) options.add(currentTz.trim());
  const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (localTz) options.add(localTz);
  return [...options];
}

/**
 * Formats the next scheduled run timestamp in the configured timezone for preview display.
 */
function formatNextRunPreview(nextRun: Date, timezone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(nextRun);
}

/**
 * Returns a human-readable status summary for the current schedule trigger configuration.
 */
function getScheduleStatusText(
  enabled: boolean,
  nextRun: Date | null,
  timezone: string,
): string {
  if (!enabled) return "Paused — enable to schedule future runs.";
  if (nextRun) return `Next: ${formatNextRunPreview(nextRun, timezone)}`;
  return "No upcoming run computed.";
}

/**
 * Node inspector configuration for `schedule_trigger` nodes.
 * Defaults to a friendly Simple builder and auto-opens Advanced cron mode for custom expressions.
 */
export function ScheduleTriggerConfig({
  data,
  onChange,
}: ScheduleTriggerConfigProps) {
  const parsedPreset = useMemo(
    () => parsePresetFromCron(data.cronExpression),
    [data.cronExpression],
  );
  const [mode, setMode] = useState<"simple" | "advanced">(() =>
    parsedPreset ? "simple" : "advanced",
  );

  const preset = parsedPreset ?? DEFAULT_PRESET;
  const timezoneOptions = useMemo(
    () => getTimeZoneOptions(data.timezone),
    [data.timezone],
  );

  const cronValid = isValidCronExpression(data.cronExpression);
  const tzValid = isValidTimeZone(data.timezone);
  const nextRun = useMemo(
    () =>
      cronValid && tzValid && data.enabled
        ? computeNextRunAt(data.cronExpression, data.timezone)
        : null,
    [cronValid, tzValid, data.enabled, data.cronExpression, data.timezone],
  );

  const updatePreset = (patch: Partial<SchedulePreset>) => {
    const nextPreset = { ...preset, ...patch };
    onChange({ cronExpression: buildCronFromPreset(nextPreset) });
  };

  const toggleWeekday = (day: number) => {
    const hasDay = preset.daysOfWeek.includes(day);
    const nextDays = hasDay
      ? preset.daysOfWeek.filter((d) => d !== day)
      : [...preset.daysOfWeek, day];
    updatePreset({ daysOfWeek: nextDays.length > 0 ? nextDays : [day] });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-lg border p-3">
        <div className="space-y-0.5">
          <Label htmlFor="schedule-enabled">Enabled</Label>
          <p className="text-muted-foreground text-xs">
            Automatically run this workflow on schedule.
          </p>
        </div>
        <Switch
          id="schedule-enabled"
          checked={data.enabled}
          onCheckedChange={(checked) => onChange({ enabled: checked })}
        />
      </div>

      <div className="flex items-center gap-1 rounded-md border p-1">
        <Button
          type="button"
          aria-pressed={mode === "simple"}
          variant={mode === "simple" ? "secondary" : "ghost"}
          size="sm"
          className="h-7 flex-1 text-xs"
          onClick={() => {
            setMode("simple");
            if (!parsedPreset) {
              onChange({ cronExpression: buildCronFromPreset(DEFAULT_PRESET) });
            }
          }}
        >
          Simple
        </Button>
        <Button
          type="button"
          aria-pressed={mode === "advanced"}
          variant={mode === "advanced" ? "secondary" : "ghost"}
          size="sm"
          className="h-7 flex-1 text-xs"
          onClick={() => setMode("advanced")}
        >
          Advanced (Cron)
        </Button>
      </div>

      {mode === "simple" ? (
        <ScheduleSimpleFields
          preset={preset}
          onUpdatePreset={updatePreset}
          onToggleWeekday={toggleWeekday}
        />
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="schedule-cron">Cron Expression (5-field)</Label>
          <Input
            id="schedule-cron"
            value={data.cronExpression}
            onChange={(e) => onChange({ cronExpression: e.target.value })}
            placeholder="0 9 * * 1-5"
            className="h-8 font-mono text-xs"
          />
          {!cronValid && (
            <p className="text-destructive text-xs">
              Enter a valid 5-field cron expression (minute hour day month
              weekday).
            </p>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="schedule-timezone">Timezone</Label>
        <Select
          value={data.timezone}
          onValueChange={(value) => onChange({ timezone: value })}
        >
          <SelectTrigger id="schedule-timezone" className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {timezoneOptions.map((tz) => (
              <SelectItem key={tz} value={tz}>
                {tz}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!tzValid && (
          <p className="text-destructive text-xs">
            Select a valid IANA timezone.
          </p>
        )}
      </div>

      <div className="bg-muted/50 space-y-0.5 rounded-md border px-3 py-2 text-xs">
        <p className="font-medium">
          {cronValid
            ? `Runs ${describeSchedule(data.cronExpression)}`
            : "Invalid schedule"}
        </p>
        <p className="text-muted-foreground">
          {getScheduleStatusText(data.enabled, nextRun, data.timezone)}
        </p>
      </div>

      {mode === "advanced" && (
        <div className="space-y-1.5">
          <Label htmlFor="schedule-sample-payload">Sample JSON Payload</Label>
          <Textarea
            id="schedule-sample-payload"
            rows={3}
            value={data.samplePayload ?? ""}
            onChange={(e) => onChange({ samplePayload: e.target.value })}
            placeholder='{"source": "schedule"}'
            className="font-mono text-xs"
          />
        </div>
      )}
    </div>
  );
}
