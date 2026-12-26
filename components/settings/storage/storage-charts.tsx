"use client";

import { FolderOpen, PieChart as PieChartIcon } from "lucide-react";
import { Bar, BarChart, Cell, Pie, PieChart, XAxis, YAxis } from "recharts";
import {
  formatSharePercent,
  STORAGE_CATEGORY_META,
  STORAGE_CATEGORY_ORDER,
  STORAGE_SOURCE_META,
  STORAGE_SOURCE_ORDER,
} from "@/components/settings/storage/storage-visuals";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import { formatStorageTotal } from "@/lib/utils/format-file-size";
import type { ChartConfig } from "@/types/components/ui/chart";
import type {
  StorageFileCategory,
  StorageSource,
  StorageSummary,
} from "@/types/settings/storage-stats";

const SOURCE_CHART_CONFIG: ChartConfig = {
  chat: { label: "Chat Attachments", color: "var(--chart-1)" },
  kb: { label: "Knowledge Bases", color: "var(--chart-2)" },
  workflow: { label: "Workflow Files", color: "var(--chart-3)" },
  unlinked: { label: "Unlinked Uploads", color: "var(--chart-4)" },
};

const CATEGORY_CHART_CONFIG: ChartConfig = {
  bytes: { label: "Size", color: "var(--chart-2)" },
};

/**
 * Props for {@link StorageCharts}.
 */
interface StorageChartsProps {
  summary: StorageSummary;
  activeSource: StorageSource | "all";
  activeCategory: StorageFileCategory | "all";
  onSelectSource: (source: StorageSource | "all") => void;
  onSelectCategory: (category: StorageFileCategory | "all") => void;
}

/**
 * Interactive 2-chart visual breakdown:
 * - Donut chart showing storage share by source (clickable to filter).
 * - Horizontal bar chart showing storage share by friendly file type.
 */
export function StorageCharts({
  summary,
  activeSource,
  activeCategory,
  onSelectSource,
  onSelectCategory,
}: StorageChartsProps) {
  const sourceChartData = STORAGE_SOURCE_ORDER.map((source) => ({
    source,
    name: STORAGE_SOURCE_META[source].label,
    bytes: summary.bySource[source].bytes,
    count: summary.bySource[source].count,
    fill: STORAGE_SOURCE_META[source].color,
  })).filter((entry) => entry.bytes > 0);

  const categoryChartData = STORAGE_CATEGORY_ORDER.map((category) => ({
    category,
    name: STORAGE_CATEGORY_META[category].label,
    bytes: summary.byCategory[category].bytes,
    count: summary.byCategory[category].count,
    fill: STORAGE_CATEGORY_META[category].color,
  }));

  const hasFiles = summary.totalBytes > 0;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center gap-2">
            <PieChartIcon className="text-muted-foreground size-4 shrink-0" />
            <CardTitle className="text-base leading-tight">
              Where Space Goes
            </CardTitle>
          </div>
          <CardDescription>
            Click a slice or label to filter files below
          </CardDescription>
        </CardHeader>
        <CardContent>
          {hasFiles && sourceChartData.length > 0 ? (
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <div className="relative h-52 w-52 shrink-0">
                <ChartContainer
                  config={SOURCE_CHART_CONFIG}
                  className="aspect-square h-52 w-52"
                >
                  <PieChart>
                    <ChartTooltip
                      content={
                        <ChartTooltipContent
                          hideLabel
                          formatter={(value, name) => (
                            <div className="flex w-full items-center justify-between gap-4">
                              <span className="text-muted-foreground">
                                {String(name)}
                              </span>
                              <span className="font-mono font-medium tabular-nums">
                                {formatStorageTotal(Number(value))}
                              </span>
                            </div>
                          )}
                        />
                      }
                    />
                    <Pie
                      data={sourceChartData}
                      dataKey="bytes"
                      nameKey="name"
                      innerRadius={62}
                      outerRadius={88}
                      paddingAngle={2}
                      strokeWidth={0}
                      isAnimationActive={false}
                      onClick={(_data, index) => {
                        const item = sourceChartData[index];
                        if (!item) return;
                        onSelectSource(
                          activeSource === item.source ? "all" : item.source,
                        );
                      }}
                    >
                      {sourceChartData.map((entry) => (
                        <Cell
                          key={entry.source}
                          fill={entry.fill}
                          className="cursor-pointer transition-opacity"
                          opacity={
                            activeSource === "all" ||
                            activeSource === entry.source
                              ? 1
                              : 0.35
                          }
                        />
                      ))}
                    </Pie>
                  </PieChart>
                </ChartContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-lg leading-tight font-bold tabular-nums">
                    {formatStorageTotal(summary.totalBytes)}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    total used
                  </span>
                </div>
              </div>

              <div className="w-full flex-1 space-y-2">
                {STORAGE_SOURCE_ORDER.map((source) => {
                  const meta = STORAGE_SOURCE_META[source];
                  const bucket = summary.bySource[source];
                  const isActive = activeSource === source;

                  return (
                    <button
                      key={source}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => onSelectSource(isActive ? "all" : source)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                        isActive
                          ? "border-primary bg-primary/10"
                          : "bg-muted/20 hover:bg-muted/50",
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: meta.color }}
                        />
                        <div className="min-w-0">
                          <div className="truncate font-medium">
                            {meta.label}
                          </div>
                          <div className="text-muted-foreground truncate text-xs">
                            {bucket.count}{" "}
                            {bucket.count === 1 ? "file" : "files"}
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="font-semibold">
                          {formatStorageTotal(bucket.bytes)}
                        </div>
                        <div className="text-muted-foreground text-xs">
                          {formatSharePercent(bucket.bytes, summary.totalBytes)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <EmptyChartState message="No storage usage yet. Uploaded files and KB documents will appear here." />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center gap-2">
            <FolderOpen className="text-muted-foreground size-4 shrink-0" />
            <CardTitle className="text-base leading-tight">
              By File Type
            </CardTitle>
          </div>
          <CardDescription>
            Breakdown across images, PDFs, documents, and spreadsheets
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {hasFiles ? (
            <>
              <ChartContainer
                config={CATEGORY_CHART_CONFIG}
                className="aspect-auto h-44 w-full"
              >
                <BarChart
                  data={categoryChartData}
                  layout="vertical"
                  margin={{ top: 0, right: 16, bottom: 0, left: 4 }}
                >
                  <XAxis type="number" hide />
                  <YAxis
                    type="category"
                    dataKey="name"
                    tickLine={false}
                    axisLine={false}
                    width={92}
                  />
                  <ChartTooltip
                    content={
                      <ChartTooltipContent
                        hideLabel
                        formatter={(value, _name, item) => (
                          <div className="flex w-full items-center justify-between gap-4">
                            <span className="text-muted-foreground">
                              {String(item.payload?.name ?? "")}
                            </span>
                            <span className="font-mono font-medium tabular-nums">
                              {formatStorageTotal(Number(value))}
                            </span>
                          </div>
                        )}
                      />
                    }
                  />
                  <Bar
                    dataKey="bytes"
                    radius={[0, 6, 6, 0]}
                    barSize={20}
                    isAnimationActive={false}
                  >
                    {categoryChartData.map((entry) => (
                      <Cell
                        key={entry.category}
                        fill={entry.fill}
                        className="cursor-pointer transition-opacity"
                        opacity={
                          activeCategory === "all" ||
                          activeCategory === entry.category
                            ? 1
                            : 0.35
                        }
                        onClick={() =>
                          onSelectCategory(
                            activeCategory === entry.category
                              ? "all"
                              : entry.category,
                          )
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ChartContainer>

              <div className="flex flex-wrap gap-2">
                {STORAGE_CATEGORY_ORDER.map((category) => {
                  const meta = STORAGE_CATEGORY_META[category];
                  const Icon = meta.icon;
                  const bucket = summary.byCategory[category];
                  const isActive = activeCategory === category;

                  return (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() =>
                        onSelectCategory(isActive ? "all" : category)
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
                        isActive
                          ? "border-primary bg-primary/10 text-foreground"
                          : "bg-muted/20 text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                      )}
                    >
                      <Icon className="size-3.5 shrink-0" />
                      <span>{meta.label}</span>
                      <span className="text-foreground font-medium tabular-nums">
                        {formatStorageTotal(bucket.bytes)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <EmptyChartState message="Upload images, PDFs, or spreadsheets to see your file type mix." />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Placeholder displayed inside a storage chart card when there is no data to visualize.
 */
function EmptyChartState({ message }: { message: string }) {
  return (
    <div className="bg-muted/30 flex min-h-52 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-6 text-center">
      <div className="bg-muted flex size-10 items-center justify-center rounded-full">
        <FolderOpen className="text-muted-foreground size-5" />
      </div>
      <p className="text-muted-foreground max-w-xs text-xs">{message}</p>
    </div>
  );
}
