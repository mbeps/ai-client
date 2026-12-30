"use client";

import {
  ArrowLeft,
  Clock,
  Filter,
  GitBranch,
  Globe,
  LayoutTemplate,
  Play,
  Repeat,
  Sparkles,
  Trash2,
  Webhook,
} from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AiStepConfig } from "@/components/workflows/canvas/config-sections/ai-step-config";
import { FilterConfig } from "@/components/workflows/canvas/config-sections/filter-config";
import { HttpRequestConfig } from "@/components/workflows/canvas/config-sections/http-request-config";
import { IfConditionConfig } from "@/components/workflows/canvas/config-sections/if-condition-config";
import { LoopConfig } from "@/components/workflows/canvas/config-sections/loop-config";
import { RenderUiConfig } from "@/components/workflows/canvas/config-sections/render-ui-config";
import { TriggerConfig } from "@/components/workflows/canvas/config-sections/trigger-config";
import { FORBIDDEN_UI_STATE_KEYS } from "@/config/ui-templates";
import type { WorkflowNodeInspectorViewProps } from "@/types/components/workflows/canvas/workflow-node-inspector-view";
import type {
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeData,
  WorkflowNodeType,
} from "@/types/workflows/workflow";

/**
 * Returns the output variable descriptors exposed by a single upstream workflow node.
 */
function getUpstreamNodeVariables(
  upstream: WorkflowNode,
  sourceHandle?: string,
): string[] {
  const varName = upstream.data.variableName;
  if (!varName) return [];
  const vars = [varName];

  if (upstream.data.kind === "ai_step") {
    if (
      upstream.data.outputMode === "structured" &&
      upstream.data.structuredOutputSchema?.fields
    ) {
      for (const field of upstream.data.structuredOutputSchema.fields) {
        if (field.name.trim()) {
          vars.push(`${varName}.${field.name.trim()}`);
        }
      }
    }
    if (
      upstream.data.requiresReview &&
      upstream.data.reviewTiming !== "before"
    ) {
      vars.push(`${varName}.userInput`);
    }
  } else if (upstream.data.kind === "loop") {
    vars.push(
      ...(sourceHandle === "body"
        ? [`${varName}.item`, `${varName}.index`]
        : [`${varName}.results`, `${varName}.items`]),
    );
  } else if (upstream.data.kind === "filter") {
    vars.push(`${varName}.items`);
  } else if (upstream.data.kind === "render_ui") {
    vars.push(`${varName}.state`);
    if (upstream.data.waitForInput === true) {
      vars.push(`${varName}.userInput`);
    }
  }

  return vars;
}

/**
 * Generates a unique binding key for an upstream variable name within the existing key set.
 */
function resolveUniqueBindingKey(
  baseKey: string,
  existingKeys: Set<string>,
): string {
  if (!existingKeys.has(baseKey)) return baseKey;
  let suffix = 2;
  while (existingKeys.has(`${baseKey}_${suffix}`)) {
    suffix += 1;
  }
  return `${baseKey}_${suffix}`;
}

/**
 * Collects all available variable descriptors from upstream nodes reachable from the selected node.
 */
function collectUpstreamVariables(
  targetId: string,
  allNodes: WorkflowNode[],
  edges: WorkflowEdge[],
): string[] {
  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));
  const visited = new Set<string>([targetId]);
  const queue = [targetId];
  const vars: string[] = [];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    for (const edge of edges) {
      if (edge.targetNodeId === currentId && !visited.has(edge.sourceNodeId)) {
        visited.add(edge.sourceNodeId);
        queue.push(edge.sourceNodeId);
        const upstream = nodeMap.get(edge.sourceNodeId);
        if (upstream) {
          vars.push(...getUpstreamNodeVariables(upstream, edge.sourceHandle));
        }
      }
    }
  }
  return vars;
}

/**
 * Returns the Lucide icon component representing the given workflow node kind.
 */
function getNodeIcon(kind: WorkflowNodeType) {
  switch (kind) {
    case "manual_trigger":
      return Play;
    case "webhook_trigger":
      return Webhook;
    case "schedule_trigger":
      return Clock;
    case "ai_step":
      return Sparkles;
    case "if_condition":
      return GitBranch;
    case "loop":
      return Repeat;
    case "filter":
      return Filter;
    case "http_request":
      return Globe;
    case "render_ui":
      return LayoutTemplate;
  }
}

/**
 * Docked inspector view for configuring a selected workflow node.
 */
export function WorkflowNodeInspectorView({
  node,
  allNodes,
  edges,
  workflowId,
  canImportCurl,
  webhookSecret,
  canvasConfig,
  requiresFileUpload,
  onRequiresFileUploadChange,
  mcpServers,
  knowledgebases = [],
  skills = [],
  agents = [],
  onBack,
  onUpdateNode,
  onDeleteNode,
  onRegenerateWebhookSecret,
}: WorkflowNodeInspectorViewProps) {
  const upstreamVars = useMemo(
    () => collectUpstreamVariables(node.id, allNodes, edges),
    [node.id, allNodes, edges],
  );

  const Icon = getNodeIcon(node.data.kind);

  const updateData = (partialData: Partial<WorkflowNodeData>) => {
    onUpdateNode(node.id, {
      data: { ...node.data, ...partialData } as WorkflowNodeData,
    });
  };

  const insertVariable = (varName: string) => {
    const token = `{{${varName}}}`;
    if (node.data.kind === "ai_step") {
      const separator = node.data.prompt ? " " : "";
      updateData({ prompt: `${node.data.prompt}${separator}${token}` });
    } else if (
      node.data.kind === "if_condition" &&
      node.data.evaluationMode === "llm"
    ) {
      updateData({
        llmConditionPrompt:
          `${node.data.llmConditionPrompt ?? ""} ${token}`.trim(),
      });
    } else if (node.data.kind === "http_request") {
      updateData({
        body: `${node.data.body ?? ""} ${token}`.trim(),
      });
    } else if (node.data.kind === "loop" && node.data.mode === "for_each") {
      updateData({ itemsTemplate: token });
    } else if (node.data.kind === "filter") {
      updateData({ itemsTemplate: token });
    } else if (node.data.kind === "render_ui") {
      const emptyIdx = node.data.stateBindings.findIndex(
        (b) => !b.valueTemplate.trim(),
      );
      if (emptyIdx !== -1) {
        updateData({
          stateBindings: node.data.stateBindings.map((binding, idx) =>
            idx === emptyIdx ? { ...binding, valueTemplate: token } : binding,
          ),
        });
      } else if (node.data.stateBindings.length < 50) {
        const baseKey = varName.split(".").pop() || varName;
        if (FORBIDDEN_UI_STATE_KEYS.has(baseKey)) return;
        const existingKeys = new Set(
          node.data.stateBindings.map((b) => b.key.trim()),
        );
        const key = resolveUniqueBindingKey(baseKey, existingKeys);
        updateData({
          stateBindings: [
            ...node.data.stateBindings,
            { key, valueTemplate: token },
          ],
        });
      }
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-2.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          aria-label="Back to palette"
          onClick={onBack}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <Icon className="text-muted-foreground h-4 w-4 shrink-0" />
        <Input
          aria-label="Node Name"
          value={node.name}
          onChange={(e) => onUpdateNode(node.id, { name: e.target.value })}
          className="focus-visible:border-input h-7 min-w-0 flex-1 border-transparent bg-transparent px-1.5 text-sm font-medium"
        />
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 p-3">
          <div className="space-y-1">
            <Label
              htmlFor="workflow-node-var"
              className="text-muted-foreground text-[11px]"
            >
              Variable Name
            </Label>
            <Input
              id="workflow-node-var"
              value={node.data.variableName}
              onChange={(e) => updateData({ variableName: e.target.value })}
              className="h-8 font-mono text-xs"
            />
          </div>

          {upstreamVars.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-muted-foreground text-[11px]">
                Upstream Variables
              </Label>
              <div className="flex flex-wrap gap-1">
                {upstreamVars.map((varName) => (
                  <Button
                    key={varName}
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-6 px-2 font-mono text-[11px]"
                    onClick={() => insertVariable(varName)}
                  >
                    {`{{${varName}}}`}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {(node.data.kind === "manual_trigger" ||
            node.data.kind === "webhook_trigger" ||
            node.data.kind === "schedule_trigger") && (
            <TriggerConfig
              key={node.id}
              workflowId={workflowId}
              webhookSecret={webhookSecret}
              requiresFileUpload={requiresFileUpload}
              onRequiresFileUploadChange={onRequiresFileUploadChange}
              data={node.data}
              onChange={updateData}
              onRegenerateWebhookSecret={onRegenerateWebhookSecret}
            />
          )}

          {node.data.kind === "ai_step" && (
            <AiStepConfig
              key={node.id}
              data={node.data}
              canvasConfig={canvasConfig}
              mcpServers={mcpServers}
              knowledgebases={knowledgebases}
              skills={skills}
              agents={agents}
              onChange={updateData}
            />
          )}

          {node.data.kind === "if_condition" && (
            <IfConditionConfig data={node.data} onChange={updateData} />
          )}

          {node.data.kind === "loop" && (
            <LoopConfig data={node.data} onChange={updateData} />
          )}

          {node.data.kind === "filter" && (
            <FilterConfig data={node.data} onChange={updateData} />
          )}

          {node.data.kind === "http_request" && (
            <HttpRequestConfig
              canImportCurl={canImportCurl}
              key={node.id}
              data={node.data}
              onChange={updateData}
            />
          )}

          {node.data.kind === "render_ui" && (
            <RenderUiConfig data={node.data} onChange={updateData} />
          )}

          <div className="border-t pt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive w-full"
              onClick={() => onDeleteNode(node.id)}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Delete Node
            </Button>
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}
