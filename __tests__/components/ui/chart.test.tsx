import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  type ChartConfig,
  ChartContainer,
  ChartLegendContent,
  ChartStyle,
  ChartTooltipContent,
} from "@/components/ui/chart";

vi.mock("recharts", () => ({
  Legend: () => null,
  Tooltip: () => null,
  ResponsiveContainer: ({
    children,
    initialDimension,
  }: {
    children: ReactNode;
    initialDimension: { width: number; height: number };
  }) => <div data-width={initialDimension.width}>{children}</div>,
}));

const Config: ChartConfig = {
  total: { label: "Total sales", color: "#123456" },
  returns: { label: "Returns", icon: () => <svg aria-label="Returns icon" /> },
  region: { label: "Region label" },
};

describe("Chart rendering", () => {
  it("gives each chart its own CSS scope and supplies initial dimensions", () => {
    const { container } = render(
      <>
        <ChartContainer
          id="sales"
          initialDimension={{ width: 480, height: 240 }}
          config={Config}
        >
          <span>Sales</span>
        </ChartContainer>
        <ChartContainer config={Config}>
          <span>Returns</span>
        </ChartContainer>
      </>,
    );
    const Charts = container.querySelectorAll("[data-chart]");
    expect(Charts[0]).toHaveAttribute("data-chart", "chart-sales");
    expect(Charts[1].getAttribute("data-chart")).toMatch(/^chart-/);
    expect(Charts[1]).not.toHaveAttribute("data-chart", "chart-sales");
    expect(screen.getByText("Sales").parentElement).toHaveAttribute(
      "data-width",
      "480",
    );
    expect(screen.getByText("Returns").parentElement).toHaveAttribute(
      "data-width",
      "320",
    );
  });

  it("scopes light and dark colors and omits invalid keys and values", () => {
    const { container, rerender } = render(
      <ChartStyle
        id="chart-sales"
        config={{
          main: { theme: { light: "#abc", dark: "rgb(1,2,3)" } },
          risky: { color: "red; color: blue" },
          "bad;key": { color: "red" },
          unstyled: { label: "Unstyled" },
          empty: { theme: { light: "", dark: "" } },
        }}
      />,
    );
    const Css = container.querySelector("style")?.textContent;
    expect(Css).toContain("[data-chart=chart-sales]");
    expect(Css).toContain(".dark [data-chart=chart-sales]");
    expect(Css).toContain("--color-main: #abc;");
    expect(Css).toContain("--color-main: rgb(1,2,3);");
    expect(Css).not.toMatch(/risky|bad;key|unstyled|--color-empty/);

    rerender(<ChartStyle id="chart-invalid;id" config={Config} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ChartStyle id="chart-sales" config={{}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it.each([ChartTooltipContent, ChartLegendContent])(
    "requires a chart container for %s",
    (Content) => {
      expect(() => render(<Content />)).toThrow(
        "useChart must be used within a <ChartContainer />",
      );
    },
  );
});

describe("Chart tooltip", () => {
  it("shows nothing for inactive or empty payloads", () => {
    render(
      <ChartContainer config={Config}>
        <ChartTooltipContent
          active={false}
          payload={[{ graphicalItemId: "inactive", name: "Inactive" }]}
        />
        <ChartTooltipContent active payload={[]} />
        <ChartTooltipContent active />
      </ChartContainer>,
    );
    expect(screen.queryByText("Inactive")).not.toBeInTheDocument();
    expect(screen.queryByText("Total sales")).not.toBeInTheDocument();
  });

  it("labels and formats values, excludes hidden entries, and renders configured icons", () => {
    render(
      <ChartContainer config={Config}>
        <ChartTooltipContent
          active
          label="total"
          payload={[
            {
              graphicalItemId: "revenue",
              name: "Revenue",
              dataKey: "income",
              value: 1234,
              color: "blue",
            },
            { graphicalItemId: "returns", name: "returns", value: "three" },
            {
              graphicalItemId: "hidden",
              name: "Hidden",
              type: "none",
              value: 99,
            },
          ]}
        />
      </ChartContainer>,
    );
    expect(screen.getByText("Total sales")).toBeVisible();
    expect(screen.getByText((1234).toLocaleString())).toBeVisible();
    expect(screen.getByText("three")).toBeVisible();
    expect(screen.getByLabelText("Returns icon")).toBeVisible();
    expect(screen.queryByText("Hidden")).not.toBeInTheDocument();
  });

  it("supports label and item formatters and omits a swatch when requested", () => {
    const Formatter = vi.fn((Value) => <span>Custom: {Value}</span>);
    const { container } = render(
      <ChartContainer config={Config}>
        <ChartTooltipContent
          active
          indicator="dashed"
          nameKey="series"
          labelKey="key"
          labelFormatter={(Label) => <span>Label: {Label}</span>}
          formatter={Formatter}
          payload={[
            {
              graphicalItemId: "first",
              name: "First",
              value: 5,
              ...{ series: "returns" },
            },
          ]}
        />
        <ChartTooltipContent
          active
          hideLabel
          hideIndicator
          color="orange"
          formatter={Formatter}
          payload={[
            { graphicalItemId: "missing", name: "No measurement" },
            { graphicalItemId: "unlabelled", value: "unlabelled" },
          ]}
        />
      </ChartContainer>,
    );
    expect(screen.getByText("Custom: 5")).toBeVisible();
    expect(Formatter).toHaveBeenCalledOnce();
    expect(screen.getByText("No measurement")).toBeVisible();
    expect(screen.getByText("unlabelled")).toBeVisible();
    expect(container.querySelector('[style*="--color-bg"]')).toBeNull();
  });

  it("nests a single series label with a dashed indicator and uses the payload fill", () => {
    const { container } = render(
      <ChartContainer config={Config}>
        <ChartTooltipContent
          active
          indicator="dashed"
          labelKey="series"
          payload={[
            {
              graphicalItemId: "sample",
              name: "Sample",
              payload: { series: "region", fill: "purple" },
              value: 0,
            },
          ]}
        />
      </ChartContainer>,
    );
    expect(screen.getByText("Region label")).toBeVisible();
    expect(screen.getByText("Sample")).toBeVisible();
    expect(screen.getByText("0")).toBeVisible();
    expect(container.querySelector('[style*="purple"]')).toHaveClass(
      "border-dashed",
    );
  });

  it("still displays a populated series when the first payload slot is missing", () => {
    const Payload = new Array<{
      graphicalItemId: string;
      name: string;
      value: number;
    }>(2);
    Payload[1] = { graphicalItemId: "arrivals", name: "Arrivals", value: 7 };
    render(
      <ChartContainer config={Config}>
        <ChartTooltipContent active payload={Payload} />
      </ChartContainer>,
    );
    expect(screen.getByText("Arrivals")).toBeVisible();
    expect(screen.getByText("7")).toBeVisible();
  });

  it("keeps a plain label when no series configuration exists", () => {
    const { container } = render(
      <ChartContainer config={Config}>
        <ChartTooltipContent
          active
          indicator="line"
          label="January"
          color="red"
          payload={[{ graphicalItemId: "unknown", dataKey: "unknown" }]}
        />
        <ChartTooltipContent active payload={[{ graphicalItemId: "empty" }]} />
      </ChartContainer>,
    );
    expect(screen.getByText("January")).toBeVisible();
    expect(container.querySelector('[style*="red"]')).toHaveClass("w-1");
    expect(screen.queryByText("null")).not.toBeInTheDocument();
  });
});

describe("Chart legend", () => {
  it("shows labels, configured icons and swatches for visible series", () => {
    const { container } = render(
      <ChartContainer config={Config}>
        <ChartLegendContent
          verticalAlign="top"
          nameKey="series"
          payload={[
            {
              value: "Returns",
              ...{ series: "returns" },
              dataKey: "wrong-key",
              color: "red",
            },
            { value: "Sales", payload: { series: "total" }, color: "blue" },
            { value: "Region", ...{ series: "region" }, type: "none" },
          ]}
        />
      </ChartContainer>,
    );
    expect(screen.getByLabelText("Returns icon")).toBeVisible();
    expect(screen.getByText("Total sales")).toBeVisible();
    expect(screen.queryByText("Region label")).not.toBeInTheDocument();
    expect(container.querySelector('[style*="blue"]')).toBeVisible();
    expect(screen.getByText("Returns").parentElement).toHaveClass("pb-3");
  });

  it("can hide icons and leaves out empty legends", () => {
    render(
      <ChartContainer config={Config}>
        <ChartLegendContent payload={[]} />
        <ChartLegendContent
          hideIcon
          payload={[
            {
              value: "Returns",
              dataKey: "returns",
              color: "red",
              payload: null as unknown as object,
            },
            { value: "" },
          ]}
        />
      </ChartContainer>,
    );
    expect(screen.getByText("Returns").parentElement).toHaveClass("pt-3");
    expect(screen.queryByLabelText("Returns icon")).not.toBeInTheDocument();
  });
});
