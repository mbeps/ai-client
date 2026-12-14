"use client";

import {
  Ban,
  Check,
  ChevronDown,
  CircleCheck,
  Hand,
  MoreHorizontal,
  Wrench,
} from "lucide-react";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { updateMcpToolApprovals } from "@/actions/mcp-servers/update-mcp-tool-approvals";
import type { DiscoveryResult } from "@/components/mcp/mcp-item-list";
import { McpItemList } from "@/components/mcp/mcp-item-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAppStore } from "@/lib/store/use-app-store";
import { cn } from "@/lib/utils";
import type { DiscoveredTool } from "@/types/mcp/discovered-tool";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { ToolPermissionMode } from "@/types/tool/approval";

const MCP_TOOL_PERMISSION_OPTIONS = [
  {
    mode: "auto" as const,
    label: "Always allow",
    icon: CircleCheck,
    activeClass: "bg-background text-foreground shadow-xs",
  },
  {
    mode: "ask" as const,
    label: "Needs approval",
    icon: Hand,
    activeClass: "bg-background text-foreground shadow-xs",
  },
  {
    mode: "block" as const,
    label: "Blocked",
    icon: Ban,
    activeClass: "bg-background text-destructive shadow-xs",
  },
] as const;

function ToolApprovalRadioGroup({
  toolName,
  currentMode,
  disabled,
  onSelect,
}: {
  toolName: string;
  currentMode: ToolPermissionMode;
  disabled: boolean;
  onSelect: (mode: ToolPermissionMode) => void;
}) {
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleRadioKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (disabled) {
      return;
    }

    let delta = 0;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      delta = 1;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      delta = -1;
    } else {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const count = MCP_TOOL_PERMISSION_OPTIONS.length;
    const nextIndex = (index + delta + count) % count;
    const nextOption = MCP_TOOL_PERMISSION_OPTIONS[nextIndex];
    radioRefs.current[nextIndex]?.focus();
    if (currentMode !== nextOption.mode) {
      onSelect(nextOption.mode);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={`Approval setting for ${toolName}`}
      className="bg-muted inline-flex items-center gap-0.5 rounded-lg p-0.5"
    >
      {MCP_TOOL_PERMISSION_OPTIONS.map((option, index) => {
        const isSelected = currentMode === option.mode;
        const Icon = option.icon;
        return (
          <button
            key={option.mode}
            ref={(el) => {
              radioRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            tabIndex={isSelected ? 0 : -1}
            aria-checked={isSelected}
            aria-label={`${option.label} ${toolName}`}
            disabled={disabled}
            onKeyDown={(event) => handleRadioKeyDown(event, index)}
            onClick={() => {
              if (!isSelected) {
                onSelect(option.mode);
              }
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-all disabled:pointer-events-none disabled:opacity-50",
              isSelected
                ? option.activeClass
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-3.5 shrink-0" />
            {isSelected && <span>{option.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Props for ToolList component.
 *
 * @interface ToolListProps
 */
export interface ToolListProps {
  /**
   * The MCP server configuration to discover tools from.
   * Used to trigger discovery via server.id.
   */
  server: McpServer;
}

function fetchTools(result: DiscoveryResult): DiscoveredTool[] {
  return result.tools;
}

function getToolKey(tool: DiscoveredTool): string {
  return tool.name;
}

function getToolLabel(tool: DiscoveredTool): string {
  return tool.name;
}

function renderToolContent(tool: DiscoveredTool) {
  return (
    <>
      {tool.description && (
        <div className="space-y-1">
          <h4 className="text-muted-foreground text-xs font-semibold">
            Description
          </h4>
          <p className="text-foreground/80 text-sm leading-relaxed">
            {tool.description}
          </p>
        </div>
      )}

      {tool.inputSchema &&
        Object.keys(
          (tool.inputSchema.properties as Record<string, unknown>) || {},
        ).length > 0 && (
          <div className="space-y-2">
            <h4 className="text-muted-foreground text-xs font-semibold">
              Parameters
            </h4>
            <div className="grid gap-2">
              {Object.entries(
                (tool.inputSchema.properties as Record<
                  string,
                  { type?: string | string[]; description?: string }
                >) || {},
              ).map(([propName, prop]) => (
                <div
                  key={propName}
                  className="border-border/50 bg-muted/50 flex flex-col gap-1 rounded-md border p-2"
                >
                  <div className="flex items-center justify-between">
                    <code className="text-primary rounded px-1.5 py-0.5 text-xs font-bold">
                      {propName}
                    </code>
                    <Badge variant="outline" className="h-4 text-[10px]">
                      {Array.isArray(prop.type)
                        ? prop.type.join(" | ")
                        : prop.type}
                      {(tool.inputSchema.required as string[])?.includes(
                        propName,
                      ) && <span className="text-destructive ml-1">*</span>}
                    </Badge>
                  </div>
                  {prop.description && (
                    <p className="text-muted-foreground text-xs italic">
                      {prop.description}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
    </>
  );
}

/**
 * Displays tools discovered from an MCP server in an expandable accordion,
 * with per-tool and bulk execution approval controls backed by
 * {@link updateMcpToolApprovals}.
 *
 * @param props - Component props
 * @param props.server - MCP server to discover tools from
 * @author Maruf Bepary
 */
export function ToolList({ server }: ToolListProps) {
  const loadMcpServers = useAppStore((s) => s.loadMcpServers);
  const [autoApprovedTools, setAutoApprovedTools] = useState<string[]>(
    server.autoApprovedTools ?? [],
  );
  const [blockedTools, setBlockedTools] = useState<string[]>(
    server.blockedTools ?? [],
  );
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setAutoApprovedTools(server.autoApprovedTools ?? []);
    setBlockedTools(server.blockedTools ?? []);
  }, [server.autoApprovedTools, server.blockedTools]);

  const autoApprovedSet = useMemo(
    () => new Set(autoApprovedTools),
    [autoApprovedTools],
  );
  const blockedSet = useMemo(() => new Set(blockedTools), [blockedTools]);

  const persistApprovals = useCallback(
    async (
      nextAutoApproved: string[],
      nextBlocked: string[],
      _discoveredTools: DiscoveredTool[],
    ) => {
      const preservedBlocked = [...new Set(nextBlocked)];
      const nextBlockedSet = new Set(preservedBlocked);
      const preservedAutoApproved = [...new Set(nextAutoApproved)].filter(
        (name) => !nextBlockedSet.has(name),
      );
      const previousAutoApproved = autoApprovedTools;
      const previousBlocked = blockedTools;

      setAutoApprovedTools(preservedAutoApproved);
      setBlockedTools(preservedBlocked);
      setIsSaving(true);
      try {
        const res = await updateMcpToolApprovals({
          serverId: server.id,
          autoApprovedTools: preservedAutoApproved,
          blockedTools: preservedBlocked,
        });
        if (!res.ok) {
          setAutoApprovedTools(previousAutoApproved);
          setBlockedTools(previousBlocked);
          toast.error(res.error.message);
          return;
        }
        setAutoApprovedTools(res.value.autoApprovedTools);
        setBlockedTools(res.value.blockedTools ?? []);
        await loadMcpServers();
        toast.success("Tool approval settings updated");
      } catch {
        setAutoApprovedTools(previousAutoApproved);
        setBlockedTools(previousBlocked);
        toast.error("Failed to update tool approval settings");
      } finally {
        setIsSaving(false);
      }
    },
    [autoApprovedTools, blockedTools, loadMcpServers, server.id],
  );

  const handleSetToolPermission = useCallback(
    (
      toolName: string,
      mode: ToolPermissionMode,
      discoveredTools: DiscoveredTool[],
    ) => {
      const nextAutoApproved =
        mode === "auto"
          ? [...autoApprovedTools, toolName]
          : autoApprovedTools.filter((name) => name !== toolName);
      const nextBlocked =
        mode === "block"
          ? [...blockedTools, toolName]
          : blockedTools.filter((name) => name !== toolName);
      void persistApprovals(nextAutoApproved, nextBlocked, discoveredTools);
    },
    [autoApprovedTools, blockedTools, persistApprovals],
  );

  const handleSetAll = useCallback(
    (mode: ToolPermissionMode, discoveredTools: DiscoveredTool[]) => {
      const allNames = discoveredTools.map((t) => t.name);
      const discoveredSet = new Set(allNames);
      const undiscoveredApproved = autoApprovedTools.filter(
        (name) => !discoveredSet.has(name),
      );
      const undiscoveredBlocked = blockedTools.filter(
        (name) => !discoveredSet.has(name),
      );
      const nextAutoApproved =
        mode === "auto"
          ? [...undiscoveredApproved, ...allNames]
          : undiscoveredApproved;
      const nextBlocked =
        mode === "block"
          ? [...undiscoveredBlocked, ...allNames]
          : undiscoveredBlocked;
      void persistApprovals(nextAutoApproved, nextBlocked, discoveredTools);
    },
    [autoApprovedTools, blockedTools, persistApprovals],
  );

  return (
    <McpItemList<DiscoveredTool>
      server={server}
      icon={Wrench}
      fetchItems={fetchTools}
      getItemKey={getToolKey}
      getItemLabel={getToolLabel}
      itemKind="tool"
      emptyMessage="No tools discovered from this server."
      renderContent={renderToolContent}
      headerActions={(items) => {
        const allApproved =
          items.length > 0 &&
          items.every(
            (t) => autoApprovedSet.has(t.name) && !blockedSet.has(t.name),
          );
        const allBlocked =
          items.length > 0 && items.every((t) => blockedSet.has(t.name));
        const noneApprovedOrBlocked =
          items.length === 0 ||
          items.every(
            (t) => !autoApprovedSet.has(t.name) && !blockedSet.has(t.name),
          );
        const batchState = allApproved
          ? "always_allow"
          : allBlocked
            ? "blocked"
            : noneApprovedOrBlocked
              ? "needs_approval"
              : "custom";

        const triggerConfig = {
          always_allow: {
            icon: CircleCheck,
            label: "Always allow",
          },
          needs_approval: {
            icon: Hand,
            label: "Needs approval",
          },
          blocked: {
            icon: Ban,
            label: "Blocked",
          },
          custom: {
            icon: MoreHorizontal,
            label: "Custom",
          },
        }[batchState];

        const TriggerIcon = triggerConfig.icon;

        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isSaving || items.length === 0}
                className="h-8 gap-1.5 rounded-lg px-2.5 text-xs font-medium"
              >
                <TriggerIcon className="size-3.5" />
                <span>{triggerConfig.label}</span>
                <ChevronDown className="text-muted-foreground size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                onClick={() => {
                  if (!noneApprovedOrBlocked) handleSetAll("ask", items);
                }}
                className="justify-between"
              >
                <span className="flex items-center gap-2">
                  <Hand className="size-4" />
                  <span>Needs approval</span>
                </span>
                {batchState === "needs_approval" && (
                  <Check className="text-primary size-4" />
                )}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  if (!allApproved) handleSetAll("auto", items);
                }}
                className="justify-between"
              >
                <span className="flex items-center gap-2">
                  <CircleCheck className="size-4" />
                  <span>Always allow</span>
                </span>
                {batchState === "always_allow" && (
                  <Check className="text-primary size-4" />
                )}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  if (!allBlocked) handleSetAll("block", items);
                }}
                className="justify-between"
              >
                <span className="flex items-center gap-2">
                  <Ban className="size-4" />
                  <span>Blocked</span>
                </span>
                {batchState === "blocked" && (
                  <Check className="text-primary size-4" />
                )}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled
                className="justify-between opacity-100"
              >
                <span className="flex items-center gap-2">
                  <MoreHorizontal className="size-4" />
                  <span>Custom</span>
                </span>
                {batchState === "custom" && (
                  <Check className="text-primary size-4" />
                )}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        );
      }}
      renderItemActions={(tool, items) => {
        const isBlocked = blockedSet.has(tool.name);
        const isApproved = !isBlocked && autoApprovedSet.has(tool.name);
        const currentMode: ToolPermissionMode = isBlocked
          ? "block"
          : isApproved
            ? "auto"
            : "ask";
        return (
          <ToolApprovalRadioGroup
            toolName={tool.name}
            currentMode={currentMode}
            disabled={isSaving}
            onSelect={(mode) => handleSetToolPermission(tool.name, mode, items)}
          />
        );
      }}
    />
  );
}
