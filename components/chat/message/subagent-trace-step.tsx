"use client";

import { Bot, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { ScratchpadViewerModal } from "@/components/chat/message/scratchpad-viewer-modal";
import { SubagentTraceDetails } from "@/components/chat/message/subagent-trace-details";
import { Badge } from "@/components/ui/badge";
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { extractSubagentOutputText } from "@/lib/chat/extract-subagent-output";
import { formatDuration } from "@/lib/chat/format-duration";
import { parseSubagentResult } from "@/lib/chat/parse-subagent-parts";
import { resolveSubagentOutcome } from "@/lib/chat/resolve-subagent-outcome";
import { useAppStore } from "@/lib/store/use-app-store";
import { cn } from "@/lib/utils";

const ROLE_STYLES: Record<
  string,
  { label: string; bg: string; text: string; border: string }
> = {
  researcher: {
    label: "Researcher",
    bg: "bg-blue-500/10 dark:bg-blue-500/20",
    text: "text-blue-700 dark:text-blue-300",
    border: "border-blue-500/30",
  },
  planner: {
    label: "Planner",
    bg: "bg-amber-500/10 dark:bg-amber-500/20",
    text: "text-amber-700 dark:text-amber-300",
    border: "border-amber-500/30",
  },
  reviewer: {
    label: "Reviewer",
    bg: "bg-purple-500/10 dark:bg-purple-500/20",
    text: "text-purple-700 dark:text-purple-300",
    border: "border-purple-500/30",
  },
  worker: {
    label: "Worker",
    bg: "bg-emerald-500/10 dark:bg-emerald-500/20",
    text: "text-emerald-700 dark:text-emerald-300",
    border: "border-emerald-500/30",
  },
};

/**
 * Properties for rendering an individual subagent execution trace step.
 */
export interface SubagentTraceStepProps {
  toolCallId: string;
  role: string;
  agentId?: string;
  agentName?: string;
  taskBrief: string;
  inputData?: string;
  result?: unknown;
  state: "running" | "done" | "error";
  messageId?: string;
  chatId?: string;
}

export function resolveTraceLineStatus(
  isRunning: boolean,
  isError: boolean,
): "running" | "error" | undefined {
  if (isRunning) return "running";
  if (isError) return "error";
  return undefined;
}

/**
 * Renders a delegated subagent activity step inside a Trace container.
 *
 * @author Maruf Bepary
 */
export function SubagentTraceStep({
  role,
  agentId,
  agentName,
  taskBrief,
  inputData,
  result,
  state,
  messageId,
  chatId,
}: SubagentTraceStepProps) {
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const agents = useAppStore((s) => s.agents);

  const lookupKey = agentId ?? role;
  const resolvedAgent = agents?.find(
    (a) =>
      a.id === lookupKey || a.name.toLowerCase() === lookupKey.toLowerCase(),
  );
  const effectiveAgentName = agentName ?? resolvedAgent?.name;
  const effectiveAgentId = agentId ?? resolvedAgent?.id;

  const customStyle = {
    label: effectiveAgentName ?? role,
    bg: "bg-purple-500/10 dark:bg-purple-500/20",
    text: "text-purple-700 dark:text-purple-300",
    border: "border-purple-500/30",
  };
  const isCustomAgent = Boolean(
    (resolvedAgent && !resolvedAgent.isBuiltIn) ||
      (effectiveAgentName && !ROLE_STYLES[effectiveAgentName.toLowerCase()]),
  );
  const roleStyle = isCustomAgent
    ? customStyle
    : (ROLE_STYLES[role.toLowerCase()] ?? customStyle);
  const displayLabel = effectiveAgentName ?? roleStyle.label;

  const outputText = useMemo(() => extractSubagentOutputText(result), [result]);
  const parsedSummary = useMemo(() => parseSubagentResult(result), [result]);

  const outcome = useMemo(
    () => resolveSubagentOutcome(state, outputText),
    [state, outputText],
  );

  const isRunning = state === "running";
  const isError = state === "error" || outcome.isError;
  const status = resolveTraceLineStatus(isRunning, isError);
  const canUseScratchpad =
    resolvedAgent?.guardrails?.scratchpadAccess !== "none";

  const headerMeta: string[] = [];
  if (parsedSummary.toolSteps.length > 0) {
    headerMeta.push(
      `${parsedSummary.toolSteps.length} ${parsedSummary.toolSteps.length === 1 ? "tool" : "tools"}`,
    );
  }
  if (parsedSummary.metadata?.durationMs !== undefined) {
    headerMeta.push(formatDuration(parsedSummary.metadata.durationMs));
  }

  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine status={status}>
          <TraceIcon>
            {isRunning ? (
              <Loader2 className="text-primary h-3.5 w-3.5 animate-spin" />
            ) : (
              <Bot className="h-3.5 w-3.5 text-purple-500" />
            )}
          </TraceIcon>
          <Badge
            variant="outline"
            title={effectiveAgentId}
            className={cn(
              "px-1.5 py-0 font-mono text-[10px] uppercase",
              roleStyle.bg,
              roleStyle.text,
              roleStyle.border,
            )}
          >
            {displayLabel}
          </Badge>
          <TraceTitle className="text-muted-foreground text-xs font-normal">
            {headerMeta.length > 0 ? headerMeta.join(" · ") : ""}
          </TraceTitle>
          <Badge
            variant={outcome.isError ? "destructive" : "outline"}
            className={cn(
              "rounded-full px-2 py-0 text-[10px] font-medium",
              !outcome.isError &&
                outcome.label === "Concerns" &&
                "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
              !outcome.isError &&
                outcome.label === "Needs Context" &&
                "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400",
            )}
          >
            {outcome.label}
          </Badge>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <SubagentTraceDetails
          taskBrief={taskBrief}
          inputData={inputData}
          result={result}
          parsed={parsedSummary}
          outputText={outputText}
          isRunning={isRunning}
          canUseScratchpad={canUseScratchpad}
          messageId={messageId}
          chatId={chatId}
          onOpenScratchpad={() => setScratchpadOpen(true)}
        />
      </TraceCollapsibleContent>

      {messageId && (
        <ScratchpadViewerModal
          open={scratchpadOpen}
          onOpenChange={setScratchpadOpen}
          messageId={messageId}
          chatId={chatId}
        />
      )}
    </TraceCollapsible>
  );
}
