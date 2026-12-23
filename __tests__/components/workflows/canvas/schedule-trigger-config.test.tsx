import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ScheduleTriggerConfig } from "@/components/workflows/canvas/config-sections/schedule-trigger-config";
import type { ScheduleTriggerNodeData } from "@/types/workflows/workflow";

function makeData(
  overrides: Partial<ScheduleTriggerNodeData> = {},
): ScheduleTriggerNodeData {
  return {
    kind: "schedule_trigger",
    variableName: "schedule1",
    cronExpression: "0 9 * * *",
    timezone: "UTC",
    enabled: true,
    ...overrides,
  };
}

describe("ScheduleTriggerConfig", () => {
  it("renders Simple Mode by default with live summary and toggles enabled", () => {
    const onChange = vi.fn();
    render(<ScheduleTriggerConfig data={makeData()} onChange={onChange} />);

    expect(screen.getByText("Runs Every day at 9:00 AM")).toBeInTheDocument();
    expect(screen.getByText(/^Next:/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Simple" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      screen.getByRole("button", { name: "Advanced (Cron)" }),
    ).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(screen.getByRole("switch", { name: /enabled/i }));
    expect(onChange).toHaveBeenCalledWith({ enabled: false });

    fireEvent.change(screen.getByLabelText("Time"), {
      target: { value: "14:30" },
    });
    expect(onChange).toHaveBeenCalledWith({ cronExpression: "30 14 * * *" });
  });

  it("shows paused message when disabled and supports hourly, weekly, and monthly controls", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ScheduleTriggerConfig
        data={makeData({ enabled: false, cronExpression: "15 * * * *" })}
        onChange={onChange}
      />,
    );

    expect(
      screen.getByText("Paused — enable to schedule future runs."),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Minute of hour (0–59)"), {
      target: { value: "45" },
    });
    expect(onChange).toHaveBeenCalledWith({ cronExpression: "45 * * * *" });

    rerender(
      <ScheduleTriggerConfig
        data={makeData({ cronExpression: "0 9 * * 1,3" })}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole("button", { name: "Mo" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Fr" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    fireEvent.click(screen.getByRole("button", { name: "Fr" }));
    expect(onChange).toHaveBeenCalledWith({ cronExpression: "0 9 * * 1,3,5" });
    fireEvent.click(screen.getByRole("button", { name: "Mo" }));
    expect(onChange).toHaveBeenCalledWith({ cronExpression: "0 9 * * 3" });

    rerender(
      <ScheduleTriggerConfig
        data={makeData({ cronExpression: "0 9 10 * *" })}
        onChange={onChange}
      />,
    );
    fireEvent.change(screen.getByLabelText("Day of month (1–28)"), {
      target: { value: "15" },
    });
    expect(onChange).toHaveBeenCalledWith({ cronExpression: "0 9 15 * *" });
  });

  it("auto-opens Advanced mode for custom crons, shows validation errors, and resets on Simple switch", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ScheduleTriggerConfig
        data={makeData({ cronExpression: "*/15 * * * *" })}
        onChange={onChange}
      />,
    );

    expect(screen.getByLabelText("Cron Expression (5-field)")).toHaveValue(
      "*/15 * * * *",
    );
    expect(screen.getByRole("button", { name: "Simple" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(
      screen.getByRole("button", { name: "Advanced (Cron)" }),
    ).toHaveAttribute("aria-pressed", "true");

    fireEvent.change(screen.getByLabelText("Sample JSON Payload"), {
      target: { value: '{"ok":true}' },
    });
    expect(onChange).toHaveBeenCalledWith({ samplePayload: '{"ok":true}' });

    rerender(
      <ScheduleTriggerConfig
        data={makeData({ cronExpression: "99 * * * *", timezone: "Mars/Base" })}
        onChange={onChange}
      />,
    );
    expect(screen.getByText("Invalid schedule")).toBeInTheDocument();
    expect(
      screen.getByText(/Enter a valid 5-field cron expression/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Select a valid IANA timezone."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Simple" }));
    expect(onChange).toHaveBeenCalledWith({ cronExpression: "0 9 * * *" });
  });
});
