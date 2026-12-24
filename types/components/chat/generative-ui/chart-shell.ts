export interface ChartSeriesItem {
  key: string;
  label: string;
  color?: string;
}

export interface BaseChartProps {
  title?: string;
  description?: string;
  data: Array<Record<string, unknown>>;
}
