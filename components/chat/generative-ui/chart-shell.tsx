"use client";

import type { ReactElement } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChartContainer } from "@/components/ui/chart";
import type { ChartSeriesItem } from "@/types/components/chat/generative-ui/chart-shell";
import type { ChartConfig } from "@/types/components/ui/chart";

/** Default palette of CSS color tokens assigned to sequential chart series. */
export const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;

/**
 * Returns the custom color for a chart series or falls back to the palette color for its index.
 */
export function getSeriesColor(index: number, customColor?: string): string {
  return customColor || CHART_COLORS[index % CHART_COLORS.length];
}

/**
 * Builds a Recharts {@link ChartConfig} map keyed by each series data key.
 */
export function buildSeriesConfig(series: ChartSeriesItem[]): ChartConfig {
  const config: ChartConfig = {};
  series.forEach((item, index) => {
    config[item.key] = {
      label: item.label,
      color: getSeriesColor(index, item.color),
    };
  });
  return config;
}

/**
 * Shared Card + ChartContainer shell with empty-state fallback for all
 * Generative UI chart adapters. Enforces `min-h-[240px]` to prevent Recharts v3
 * zero-height collapse inside flex/tab containers.
 */
export function ChartCardShell({
  title,
  description,
  isEmpty,
  config,
  children,
}: {
  title?: string;
  description?: string;
  isEmpty: boolean;
  config: ChartConfig;
  children: ReactElement;
}) {
  return (
    <Card className="w-full">
      {(title || description) && (
        <CardHeader className="pb-2">
          {title && <CardTitle className="text-base">{title}</CardTitle>}
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
      )}
      <CardContent>
        {isEmpty ? (
          <div className="bg-muted/40 text-muted-foreground flex min-h-[240px] w-full items-center justify-center rounded-md border border-dashed text-sm">
            No chart data available
          </div>
        ) : (
          <ChartContainer config={config} className="min-h-[240px] w-full">
            {children}
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}
