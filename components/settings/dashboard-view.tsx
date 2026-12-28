"use client";

import {
  Activity,
  Bot,
  Brain,
  Cpu,
  Database,
  FileText,
  FolderKanban,
  GitBranch,
  Languages,
  type LucideIcon,
  Plug,
  Puzzle,
  Server,
  Sparkles,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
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
  DashboardStats,
  EnabledCountSummary,
} from "@/types/settings/dashboard-stats";

const ACTIVITY_CHART_CONFIG = {
  count: {
    label: "Chats",
    color: "var(--chart-1)",
  },
} satisfies ChartConfig;

const NUMBER_FORMAT = new Intl.NumberFormat("en-US");
/**
 * Formats a numeric count with locale grouping separators.
 */
const formatCount = (value: number): string => NUMBER_FORMAT.format(value);

/**
 * Formats an enabled/total summary as an `enabled / total` ratio string.
 */
function formatRatio(summary: EnabledCountSummary): string {
  return `${summary.enabled} / ${summary.total}`;
}

/**
 * Formats an ISO date string into a compact localized short date.
 */
function formatShortDate(isoDate: string): string {
  const [, month, day] = isoDate.split("-");
  if (!month || !day) return isoDate;
  return `${month}/${day}`;
}

/**
 * Semantic visual tone for dashboard status rows and badges.
 */
type StatusTone = "success" | "info" | "warning" | "danger" | "neutral";

const TONE_DOT_CLASSES: Record<StatusTone, string> = {
  success: "bg-emerald-500",
  info: "bg-blue-500",
  warning: "bg-amber-500",
  danger: "bg-rose-500",
  neutral: "bg-muted-foreground/50",
};

/**
 * Row item rendered inside a dashboard {@link StatusCard}.
 */
interface StatusRowItem {
  label: string;
  count: number;
  tone: StatusTone;
}

/**
 * Summary tile item displayed in the dashboard workspace section.
 */
interface WorkspaceTileItem {
  label: string;
  value: number;
  icon: LucideIcon;
}

/**
 * Enabled/total configuration ratio entry shown on the dashboard.
 */
interface ConfigRatioItem {
  label: string;
  summary: EnabledCountSummary;
  icon: LucideIcon;
}

/**
 * Card grouping related status rows with a header icon, title, and optional action link.
 */
function StatusCard({
  title,
  description,
  icon: Icon,
  badgeText,
  items,
}: {
  title: string;
  description: string;
  icon: LucideIcon;
  badgeText: string;
  items: StatusRowItem[];
}) {
  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Icon className="text-muted-foreground size-4 shrink-0" />
            <CardTitle className="text-base leading-tight">{title}</CardTitle>
          </div>
          <Badge variant="secondary" className="shrink-0 tabular-nums">
            {badgeText}
          </Badge>
        </div>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex-1 pt-0">
        <dl className="bg-muted/20 divide-y rounded-lg border">
          {items.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
            >
              <dt className="text-muted-foreground flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    item.count > 0
                      ? TONE_DOT_CLASSES[item.tone]
                      : "bg-muted-foreground/25",
                  )}
                />
                <span>{item.label}</span>
              </dt>
              <dd
                className={cn(
                  "font-medium tabular-nums",
                  item.count === 0 && "text-muted-foreground/60 font-normal",
                )}
              >
                {formatCount(item.count)}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

/**
 * Props for {@link DashboardView}.
 */
interface DashboardViewProps {
  stats: DashboardStats;
}

/**
 * Read-only summary view for `/settings/dashboard`.
 * Renders KPI cards, 30-day chat activity bar chart, and compact entity/run breakdowns.
 */
export function DashboardView({ stats }: DashboardViewProps) {
  const totalStorageBytes = stats.attachments.bytes + stats.kbDocuments.bytes;
  const hasRecentActivity = stats.chatActivity30d.some(
    (point) => point.count > 0,
  );
  const totalWorkflowRuns = Object.values(stats.workflowRuns).reduce(
    (sum, n) => sum + n,
    0,
  );
  const totalTranslations = Object.values(stats.workflowTranslations).reduce(
    (sum, n) => sum + n,
    0,
  );

  const kpiCards = [
    {
      label: "Chats",
      value: formatCount(stats.workspace.chats),
      hint: `${formatCount(stats.workspace.projects)} projects · ${formatCount(stats.workspace.agents)} agents`,
    },
    {
      label: "Messages",
      value: formatCount(stats.workspace.messages),
      hint: "Across all conversations",
    },
    {
      label: "Storage Used",
      value: formatStorageTotal(totalStorageBytes),
      hint: `${formatCount(stats.attachments.count)} attachments · ${formatCount(stats.kbDocuments.total)} KB docs`,
    },
    {
      label: "Indexed Chunks",
      value: formatCount(stats.kbDocuments.chunks),
      hint: `${formatCount(stats.kbDocuments.tokens)} tokens indexed`,
    },
  ];

  const workspaceItems: WorkspaceTileItem[] = [
    { label: "Projects", value: stats.workspace.projects, icon: FolderKanban },
    { label: "Agents", value: stats.workspace.agents, icon: Bot },
    {
      label: "Knowledge Bases",
      value: stats.workspace.knowledgebases,
      icon: Database,
    },
    { label: "Workflows", value: stats.workspace.workflows, icon: GitBranch },
    { label: "Prompts", value: stats.config.prompts, icon: Sparkles },
    { label: "Memories", value: stats.config.memories, icon: Brain },
  ];

  const configItems: ConfigRatioItem[] = [
    { label: "Providers", summary: stats.config.providers, icon: Server },
    { label: "Models", summary: stats.config.models, icon: Cpu },
    { label: "Skills", summary: stats.config.skills, icon: Puzzle },
    { label: "Connectors", summary: stats.config.connectors, icon: Plug },
  ];

  const kbStatusItems: StatusRowItem[] = [
    {
      label: "Ready",
      count: stats.kbDocuments.byStatus.ready,
      tone: "success",
    },
    {
      label: "Processing",
      count: stats.kbDocuments.byStatus.processing,
      tone: "info",
    },
    {
      label: "Pending",
      count: stats.kbDocuments.byStatus.pending,
      tone: "warning",
    },
    {
      label: "Failed",
      count: stats.kbDocuments.byStatus.failed,
      tone: "danger",
    },
  ];

  const workflowRunItems: StatusRowItem[] = [
    {
      label: "Completed",
      count: stats.workflowRuns.completed,
      tone: "success",
    },
    { label: "Running", count: stats.workflowRuns.running, tone: "info" },
    {
      label: "Awaiting Review",
      count: stats.workflowRuns.awaiting_review,
      tone: "warning",
    },
    {
      label: "Awaiting Tool Approval",
      count: stats.workflowRuns.awaiting_tool_approval,
      tone: "warning",
    },
    { label: "Pending", count: stats.workflowRuns.pending, tone: "neutral" },
    { label: "Failed", count: stats.workflowRuns.failed, tone: "danger" },
  ];

  const translationItems: StatusRowItem[] = [
    {
      label: "Completed",
      count: stats.workflowTranslations.completed,
      tone: "success",
    },
    {
      label: "Translating",
      count: stats.workflowTranslations.translating,
      tone: "info",
    },
    {
      label: "Pending",
      count: stats.workflowTranslations.pending,
      tone: "warning",
    },
    {
      label: "Failed",
      count: stats.workflowTranslations.failed,
      tone: "danger",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpiCards.map((card) => (
          <Card key={card.label} className="gap-2 py-4">
            <CardHeader>
              <CardDescription>{card.label}</CardDescription>
              <CardTitle className="text-2xl leading-tight tabular-nums">
                {card.value}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-muted-foreground text-xs">
              {card.hint}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base leading-tight">
            Chat Activity (Last 30 Days)
          </CardTitle>
          <CardDescription>
            Daily count of newly created chats (UTC)
          </CardDescription>
        </CardHeader>
        <CardContent>
          {hasRecentActivity ? (
            <ChartContainer
              config={ACTIVITY_CHART_CONFIG}
              className="aspect-auto h-60 w-full"
            >
              <BarChart data={stats.chatActivity30d}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={24}
                  tickFormatter={formatShortDate}
                />
                <YAxis
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  width={32}
                />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      labelFormatter={(label) =>
                        typeof label === "string"
                          ? formatShortDate(label)
                          : label
                      }
                    />
                  }
                />
                <Bar
                  dataKey="count"
                  fill="var(--color-count)"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ChartContainer>
          ) : (
            <div className="bg-muted/40 text-muted-foreground flex min-h-60 w-full items-center justify-center rounded-md border border-dashed text-sm">
              No chat activity in the last 30 days.
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <FolderKanban className="text-muted-foreground size-4 shrink-0" />
              <CardTitle className="text-base leading-tight">
                Workspace
              </CardTitle>
            </div>
            <CardDescription>
              Entities created and scoped to your account
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {workspaceItems.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.label}
                    className="bg-muted/20 flex flex-col gap-2 rounded-lg border p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Icon className="text-muted-foreground size-4 shrink-0" />
                      <span className="text-xl font-semibold tabular-nums">
                        {formatCount(item.value)}
                      </span>
                    </div>
                    <span className="text-muted-foreground truncate text-xs font-medium">
                      {item.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Server className="text-muted-foreground size-4 shrink-0" />
              <CardTitle className="text-base leading-tight">
                Configuration
              </CardTitle>
            </div>
            <CardDescription>
              Enabled providers, models, skills, and connectors
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 pt-0">
            {configItems.map((item) => {
              const Icon = item.icon;
              const pct =
                item.summary.total > 0
                  ? Math.round(
                      (item.summary.enabled / item.summary.total) * 100,
                    )
                  : 0;
              return (
                <div
                  key={item.label}
                  className="bg-muted/20 space-y-2 rounded-lg border px-3 py-2.5"
                >
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-muted-foreground flex items-center gap-2">
                      <Icon className="size-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatRatio(item.summary)}
                    </span>
                  </div>
                  <div className="bg-muted h-1.5 w-full overflow-hidden rounded-full">
                    <div
                      className="bg-primary h-full rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <StatusCard
          title="Knowledge Base Documents"
          description="Document ingestion status"
          icon={FileText}
          badgeText={`${formatCount(stats.kbDocuments.total)} docs`}
          items={kbStatusItems}
        />
        <StatusCard
          title="Workflow Runs"
          description="Execution status totals"
          icon={Activity}
          badgeText={`${formatCount(totalWorkflowRuns)} runs`}
          items={workflowRunItems}
        />
        <StatusCard
          title="Translations"
          description="Translation job status"
          icon={Languages}
          badgeText={`${formatCount(totalTranslations)} translations`}
          items={translationItems}
        />
      </div>
    </div>
  );
}
