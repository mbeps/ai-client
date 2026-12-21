"use client";

import {
  Bot,
  ChevronRight,
  Clock,
  Cpu,
  FileCode,
  Info,
  Layers,
  Loader2,
  Workflow,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  getScratchpadFilesAction,
  type ScratchpadFile,
} from "@/actions/subagents/get-scratchpad";
import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { ReasoningTraceStep } from "@/components/chat/message/reasoning-trace-step";
import { ToolTraceStep } from "@/components/chat/message/tool-trace-step";
import { TraceContextUsage } from "@/components/chat/message/trace-context-usage";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Trace } from "@/components/ui/trace";
import { isErrorResult } from "@/lib/chat/build-trace-steps";
import { formatDuration } from "@/lib/chat/format-duration";
import type {
  ParsedSubagentResult,
  SubagentExecutionMetadata,
} from "@/lib/chat/parse-subagent-parts";

const EMPTY_INPUT_RE = /^\{\s*\}$/;
const STATUS_PREFIX_RE =
  /^(?:\*{0,2})STATUS:\s*(?:DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED)(?:\*{0,2})[:\s-]*/i;

function SubagentMetadataBar({
  metadata,
}: {
  metadata?: SubagentExecutionMetadata;
}) {
  if (!metadata) return null;

  const hasContent =
    metadata.modelId ||
    metadata.durationMs !== undefined ||
    metadata.stepCount !== undefined ||
    metadata.usage?.totalTokens !== undefined;
  if (!hasContent) return null;

  return (
    <div className="border-border/40 bg-muted/30 text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-2.5 py-1.5 text-[11px]">
      {metadata.modelId && (
        <span className="inline-flex items-center gap-1 font-mono">
          <Cpu className="size-3 shrink-0" />
          <span className="text-foreground/80">{metadata.modelId}</span>
        </span>
      )}
      {metadata.durationMs !== undefined && (
        <span className="inline-flex items-center gap-1 font-mono">
          <Clock className="size-3 shrink-0" />
          <span>{formatDuration(metadata.durationMs)}</span>
        </span>
      )}
      {metadata.stepCount !== undefined && (
        <span className="inline-flex items-center gap-1 font-mono">
          <Layers className="size-3 shrink-0" />
          <span>
            {metadata.maxSteps !== undefined
              ? `${metadata.stepCount} / ${metadata.maxSteps} steps`
              : `${metadata.stepCount} steps`}
          </span>
        </span>
      )}
      {metadata.usage?.totalTokens !== undefined && (
        <span className="font-mono">
          {metadata.usage.totalTokens.toLocaleString()} tokens
        </span>
      )}
      {metadata.finishReason && metadata.finishReason !== "stop" && (
        <Badge variant="outline" className="px-1.5 py-0 font-mono text-[10px]">
          {metadata.finishReason}
        </Badge>
      )}
    </div>
  );
}

/**
 * Props for rendering the expanded details of a subagent execution step.
 *
 * @author Maruf Bepary
 */
export interface SubagentTraceDetailsProps {
  taskBrief: string;
  inputData?: string;
  result?: unknown;
  parsed: ParsedSubagentResult;
  outputText: string;
  isRunning: boolean;
  canUseScratchpad: boolean;
  messageId?: string;
  chatId?: string;
  onOpenScratchpad: (fileId?: string) => void;
}

/**
 * Renders the collapsible details for a subagent trace step.
 * Mounted only when the accordion is expanded.
 *
 * @author Maruf Bepary
 */
export function SubagentTraceDetails({
  taskBrief,
  inputData,
  result,
  parsed,
  outputText,
  isRunning,
  canUseScratchpad,
  messageId,
  chatId,
  onOpenScratchpad,
}: SubagentTraceDetailsProps) {
  const [scratchpadFiles, setScratchpadFiles] = useState<ScratchpadFile[]>([]);

  useEffect(() => {
    if (
      isRunning ||
      !canUseScratchpad ||
      !messageId ||
      messageId === "streaming"
    ) {
      return;
    }
    let cancelled = false;
    const load = chatId
      ? getScratchpadFilesAction(chatId, messageId, { summaryOnly: true })
      : getScratchpadFilesAction(messageId, undefined, { summaryOnly: true });
    load
      .then((res) => {
        if (!cancelled && res.ok) {
          setScratchpadFiles(res.value);
        }
      })
      .catch(() => {
        // Non-fatal: scratchpad list stays hidden on transient lookup error
      });
    return () => {
      cancelled = true;
    };
  }, [canUseScratchpad, chatId, messageId, isRunning]);

  const trimmedInput = inputData?.trim() ?? "";
  const hasInputData = Boolean(
    trimmedInput &&
      !EMPTY_INPUT_RE.test(trimmedInput) &&
      trimmedInput !== "None provided.",
  );

  const rawFindings = parsed.textContent || (!isRunning ? outputText : "");
  const displayFindings = rawFindings
    ? rawFindings.replace(STATUS_PREFIX_RE, "").trim() || rawFindings
    : "";

  const hasTraceActivity =
    parsed.reasoningText.length > 0 ||
    parsed.isStreamingReasoning ||
    parsed.toolSteps.length > 0;

  const showScratchpadSection =
    canUseScratchpad && Boolean(messageId) && scratchpadFiles.length > 0;

  return (
    <div className="bg-muted/20 space-y-3 rounded-md p-3 text-xs">
      <div className="min-w-0">
        <TraceContextUsage args={{ taskBrief, inputData }} result={result} />
      </div>

      <SubagentMetadataBar metadata={parsed.metadata} />

      {showScratchpadSection && (
        <div>
          <div className="text-muted-foreground mb-1.5 flex items-center gap-1.5 text-[10px] font-bold tracking-wider uppercase">
            <FileCode className="h-3 w-3 text-purple-600 dark:text-purple-400" />
            <span>Scratchpads</span>
            <Badge
              variant="secondary"
              className="px-1.5 py-0 font-mono text-[10px]"
            >
              {scratchpadFiles.length}
            </Badge>
          </div>
          <div className="border-border/50 bg-background/50 divide-border/40 divide-y overflow-hidden rounded-lg border">
            {scratchpadFiles.map((file) => {
              const fileName = file.filePath.split("/").pop() || file.filePath;
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onOpenScratchpad(file.id)}
                  className="hover:bg-muted/60 focus-visible:ring-ring flex w-full cursor-pointer items-center gap-2.5 px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset"
                >
                  <FileCode className="h-3.5 w-3.5 shrink-0 text-purple-600 dark:text-purple-400" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                    {fileName}
                  </span>
                  <ChevronRight className="text-muted-foreground/60 h-3.5 w-3.5 shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <div className="text-muted-foreground mb-1.5 flex items-center gap-1.5 text-[10px] font-bold tracking-wider uppercase">
          <Workflow className="h-3 w-3 text-purple-600 dark:text-purple-400" />
          <span>Delegated Prompt</span>
        </div>
        <div className="text-foreground rounded-lg border border-purple-500/20 bg-purple-500/5 p-3 text-xs leading-relaxed">
          <MarkdownRenderer content={taskBrief} />
        </div>
      </div>

      {hasInputData && (
        <div>
          <div className="text-muted-foreground mb-1.5 text-[10px] font-bold tracking-wider uppercase">
            Context Pointers & Input Data
          </div>
          <div className="border-border/40 bg-muted/40 text-muted-foreground overflow-x-auto rounded-lg border p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
            {inputData}
          </div>
        </div>
      )}

      {hasTraceActivity && (
        <div>
          <div className="text-muted-foreground mb-1.5 text-[10px] font-bold tracking-wider uppercase">
            Execution Trace
          </div>
          <div className="border-border/50 bg-background/50 rounded-lg border p-2.5">
            <Trace>
              {(parsed.reasoningText.length > 0 ||
                parsed.isStreamingReasoning) && (
                <ReasoningTraceStep
                  text={parsed.reasoningText}
                  running={parsed.isStreamingReasoning}
                />
              )}
              {parsed.toolSteps.map((step) => {
                const nestedState =
                  step.status === "calling"
                    ? "running"
                    : isErrorResult(step.result)
                      ? "error"
                      : "done";
                return (
                  <ToolTraceStep
                    key={step.toolCallId}
                    toolCallId={step.toolCallId}
                    toolName={step.toolName}
                    serverName={step.serverName}
                    isMcp={Boolean(step.serverName)}
                    args={step.args}
                    result={step.result}
                    state={nestedState}
                  />
                );
              })}
            </Trace>
          </div>
        </div>
      )}

      {(displayFindings || isRunning) && (
        <div>
          <div className="text-muted-foreground mb-1.5 flex items-center gap-1.5 text-[10px] font-bold tracking-wider uppercase">
            <Bot className="h-3 w-3 text-purple-600 dark:text-purple-400" />
            <span>Worker Findings</span>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Worker findings info"
                    className="text-muted-foreground/70 hover:text-foreground inline-flex cursor-help items-center"
                  >
                    <Info className="h-3 w-3" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">
                  This output is returned to the main agent.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <div className="border-border/60 bg-background/80 text-foreground rounded-lg border p-3 text-xs leading-relaxed shadow-xs">
            {displayFindings ? (
              <>
                <MarkdownRenderer content={displayFindings} />
                {isRunning && parsed.isStreamingText && (
                  <span className="bg-primary/40 ml-1 inline-block h-3.5 w-1.5 animate-pulse align-middle" />
                )}
              </>
            ) : (
              <span className="text-muted-foreground inline-flex items-center gap-1.5 italic">
                <Loader2 className="h-3 w-3 animate-spin" />
                Subagent is working...
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
