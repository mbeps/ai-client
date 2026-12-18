import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Slider } from "@/components/ui/slider";

describe("Slider component", () => {
  it("renders with default props", () => {
    render(<Slider defaultValue={50} min={0} max={100} step={1} aria-label="Volume" />);
    const slider = screen.getByRole("slider", { name: "Volume" });
    expect(slider).toBeInTheDocument();
    expect(slider).toHaveAttribute("aria-valuenow", "50");
  });

  it("renders discrete tick notches when showTicks is true", () => {
    const { container } = render(
      <Slider defaultValue={0} min={0} max={3} step={1} showTicks aria-label="Effort" />,
    );
    // Should render 4 notch dots: 0, 1, 2, 3
    const ticks = container.querySelectorAll("span.rounded-full");
    expect(ticks.length).toBe(4);
  });

  it.each([true, false])("supports two range handles from %s-controlled values", (Controlled) => {
    const Selection = Controlled ? { value: [2, 8] } : { defaultValue: [2, 8] };
    render(<Slider {...Selection} min={0} max={10} aria-label="Range" />);
    expect(screen.getAllByRole("slider").map((Thumb) => Thumb.getAttribute("aria-valuenow"))).toEqual(["2", "8"]);
  });

  it("defaults to the minimum and does not show ticks for a fixed value", () => {
    const { container } = render(<Slider min={4} max={4} showTicks aria-label="Fixed" />);
    expect(screen.getByRole("slider", { name: "Fixed" })).toHaveAttribute("aria-valuenow", "4");
    expect(container.querySelectorAll("span.rounded-full")).toHaveLength(0);
  });

  it("handles value change events", () => {
    const onValueChange = vi.fn();
    render(
      <Slider
        value={1}
        min={0}
        max={3}
        step={1}
        onValueChange={onValueChange}
        aria-label="Level"
      />,
    );

    const slider = screen.getByRole("slider", { name: "Level" });
    fireEvent.change(slider, { target: { value: "2" } });
    expect(onValueChange).toHaveBeenCalled();
  });
});
