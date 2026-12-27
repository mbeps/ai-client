"use client";

import { Ban, CheckCircle2, Circle, Loader2, XCircle } from "lucide-react";
import { TraceContextUsage } from "@/components/chat/message/trace-context-usage";
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { getInternalToolDisplayName } from "@/config/tools";
import { cn } from "@/lib/utils";
import type { ToolTraceStepProps } from "@/types/components/chat/message/tool-trace-step";

const DETAIL_FIELDS: Record<string, string[]> = {
  manage_artifact: ["type"],
  load_skill: ["skillName"],
  get_file_url: ["fileName"],
  app_help: ["topic"],
  inspect_workspace: ["action", "resource"],
  manage_project: ["action", "name"],
  manage_agent: ["action", "name"],
  manage_prompt: ["action", "title"],
  manage_workflow: ["action", "name"],
  manage_skill: ["action", "skillName", "name"],
};

/**
 * Props for the tool trace step title row.
 */
interface ToolTraceTitleProps {
  isMcp: boolean;
  serverName?: string;
  toolName: string;
}

/**
 * Renders the tool title displaying human-readable names for internal tools or server separation for MCP tools.
 *
 * @param props - Tool naming properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
export function ToolTraceTitle({
  isMcp,
  serverName,
  toolName,
}: ToolTraceTitleProps) {
  const isServerInternal =
    !serverName || serverName === "Internal" || serverName === "System";
  const internalDisplayName = isServerInternal
    ? getInternalToolDisplayName(toolName)
    : undefined;

  if (internalDisplayName) {
    return (
      <span className="text-foreground/90 text-xs font-semibold">
        {internalDisplayName}
      </span>
    );
  }

  if (isMcp && serverName) {
    return (
      <span className="flex items-center gap-1.5 font-mono text-xs">
        <span className="text-foreground/90 font-semibold">{serverName}</span>
        <Circle className="fill-muted-foreground/50 text-muted-foreground/50 size-1.5" />
        <span>{toolName}</span>
      </span>
    );
  }
  return <span className="font-mono text-xs">{toolName}</span>;
}

/**
 * Props for the collapsible tool trace result panel.
 */
interface ToolTraceResultPanelProps {
  isError: boolean;
  result: unknown;
}

/**
 * Renders the completed tool result payload box.
 *
 * @param props - Execution result and error status.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
export function ToolTraceResultPanel({
  isError,
  result,
}: ToolTraceResultPanelProps) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2">
        <span className="text-muted-foreground text-[10px] font-bold tracking-wider uppercase">
          Result
        </span>
        <div className="bg-muted h-px flex-1" />
      </div>
      <div
        className={cn(
          "max-h-80 overflow-auto rounded-lg border",
          isError
            ? "border-destructive/20 bg-destructive/5 text-destructive"
            : "border-border/60 bg-background/70 text-foreground/90",
        )}
      >
        <div className="p-3">
          <pre className="font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap">
            {typeof result === "string"
              ? result
              : JSON.stringify(result, null, 2)}
          </pre>
        </div>
      </div>
    </div>
  );
}

/**
 * Renders an MCP or system tool execution step inside a Trace container.
 *
 * @author Maruf Bepary
 */
export function ToolTraceStep({
  toolName,
  serverName,
  isMcp,
  args,
  result,
  state,
}: ToolTraceStepProps) {
  const isInternal =
    (!serverName || serverName === "Internal" || serverName === "System") &&
    !!getInternalToolDisplayName(toolName);
  const fields =
    isInternal && args && typeof args === "object" && !Array.isArray(args)
      ? Object.entries(args)
      : [];
  const detail =
    isInternal && args && typeof args === "object" && !Array.isArray(args)
      ? (DETAIL_FIELDS[toolName] ?? [])
          .map((key) => (args as Record<string, unknown>)[key])
          .filter(
            (value): value is string =>
              typeof value === "string" && value.trim().length > 0,
          )
          .join(" ")
      : "";
  const isError = state === "error";
  const isDenied = state === "denied";
  const isRunning = state === "running";
  const status: "running" | "error" | undefined = isRunning
    ? "running"
    : isError
      ? "error"
      : undefined;

  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine status={status}>
          <TraceIcon>
            {isRunning ? (
              <Loader2 className="text-primary h-3.5 w-3.5 animate-spin" />
            ) : isDenied ? (
              <Ban className="text-muted-foreground h-3.5 w-3.5" />
            ) : isError ? (
              <XCircle className="text-destructive h-3.5 w-3.5" />
            ) : (
              <CheckCircle2 className="text-success h-3.5 w-3.5" />
            )}
          </TraceIcon>
          <TraceTitle>
            <ToolTraceTitle
              isMcp={isMcp}
              serverName={serverName}
              toolName={toolName}
            />
            {detail && (
              <span className="text-muted-foreground ml-1.5 text-xs">
                · {detail}
              </span>
            )}
          </TraceTitle>
          <TraceDescription className="text-muted-foreground text-[11px]">
            {isRunning
              ? "Running..."
              : isDenied
                ? "Denied"
                : isError
                  ? "Failed"
                  : "Success"}
          </TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <div className="border-border/60 bg-muted/20 mt-2 space-y-4 rounded-xl border p-3 sm:p-4">
          <TraceContextUsage args={args} result={result} />
          {fields.length > 0 && (
            <dl className="border-border/60 bg-background/70 divide-border/60 max-h-60 divide-y overflow-auto rounded-lg border">
              {fields.map(([key, value]) => (
                <div
                  key={key}
                  className="grid gap-1 px-3 py-2 sm:grid-cols-[minmax(7rem,auto)_1fr] sm:gap-4"
                >
                  <dt className="text-muted-foreground text-xs font-medium">
                    {key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ")}
                  </dt>
                  <dd className="text-foreground min-w-0 text-xs break-words whitespace-pre-wrap">
                    {typeof value === "string"
                      ? value
                      : JSON.stringify(value, null, 2)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <details open={fields.length === 0}>
            <summary className="text-muted-foreground mb-1.5 cursor-pointer text-[10px] font-bold tracking-wider uppercase">
              Arguments
            </summary>
            <div className="border-border/60 bg-background/70 max-h-60 overflow-auto rounded-lg border">
              <div className="p-3">
                <pre className="text-foreground/90 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap">
                  {JSON.stringify(args, null, 2)}
                </pre>
              </div>
            </div>
          </details>
          {!isRunning && (
            <ToolTraceResultPanel isError={isError} result={result} />
          )}
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}
