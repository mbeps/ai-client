/** Series configuration for a plotted line, bar, or area in a chart. */
export interface ChartSeriesItem {
  key: string;
  label: string;
  color?: string;
}

/** Shared props for generative UI chart components. */
export interface BaseChartProps {
  title?: string;
  description?: string;
  data: Array<Record<string, unknown>>;
}
