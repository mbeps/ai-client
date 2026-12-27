"use client";

import { CheckSquare, Search, Square } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { discoverMcpServerTools } from "@/actions/mcp/discover-mcp-server-tools";
import { InternalToolsSection } from "@/components/chat/tool-picker/internal-tools-section";
import { ServerToolsSection } from "@/components/chat/tool-picker/server-tools-section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PICKER_INTERNAL_TOOLS } from "@/config/tools";
import { cn } from "@/lib/utils";
import type { ServerContentState } from "@/types/components/chat/tool-picker/server-tools-section";
import type { ToolPickerListProps } from "@/types/components/chat/tool-picker-list";
import type { PickerInternalTool } from "@/types/config/tools";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";

/**
 * Performs matches internal tools search.
 *
 * @param search - Target search
 * @returns The resolved result
 * @author Maruf Bepary
 */
function matchesInternalToolsSearch(
  search: string,
  tools: readonly PickerInternalTool[],
): boolean {
  const lowerSearch = search.toLowerCase();
  return tools.some(
    (tool) =>
      tool.title.toLowerCase().includes(lowerSearch) ||
      tool.description.toLowerCase().includes(lowerSearch) ||
      tool.toolName.toLowerCase().includes(lowerSearch) ||
      tool.keywords.some((kw) => kw.toLowerCase().includes(lowerSearch)),
  );
}

/**
 * Performs should show no tools found.
 *
 * @param filteredServersLength - Target filtered servers length
 * @param search - Target search
 * @param internalTools - Available internal tools
 * @returns The resolved result
 * @author Maruf Bepary
 */
function shouldShowNoToolsFound(
  filteredServersLength: number,
  search: string,
  internalTools: readonly PickerInternalTool[],
): boolean {
  return (
    filteredServersLength === 0 &&
    search.length > 0 &&
    !matchesInternalToolsSearch(search, internalTools)
  );
}

/**
 * Renders the tool picker list header component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function ToolPickerListHeader({
  isAllSelected,
  selectedCount,
  totalCount,
  onToggleAll,
  disabled,
}: {
  isAllSelected: boolean;
  selectedCount: number;
  totalCount: number;
  onToggleAll: () => void;
  disabled: boolean;
}) {
  return (
    <div className="text-muted-foreground flex shrink-0 items-center justify-between px-0.5 text-xs">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-muted-foreground hover:text-foreground h-7 gap-1.5 px-2 text-xs font-medium"
        onClick={onToggleAll}
        disabled={disabled}
      >
        {isAllSelected ? (
          <Square className="h-3.5 w-3.5" />
        ) : (
          <CheckSquare className="h-3.5 w-3.5" />
        )}
        <span>{isAllSelected ? "Deselect All" : "Select All"}</span>
      </Button>
      <span>
        {selectedCount > 0
          ? `${selectedCount}/${totalCount} selected ${totalCount === 1 ? "tool" : "tools"}`
          : `${totalCount} ${totalCount === 1 ? "tool" : "tools"} available`}
      </span>
    </div>
  );
}

/**
 * List component for discovering and selecting MCP tools from multiple servers.
 * Dynamically fetches tools on server expansion, displays loading states and errors.
 * Supports bulk selection per server and individual tool toggling with search filtering.
 *
 * @param props.servers - Array of MCP servers to discover tools from.
 * @param props.selectedTools - Set of selected tool IDs (format: 'serverId:toolName').
 * @param props.onToggleTool - Callback to toggle a single tool's selection.
 * @param props.onBulkSelect - Callback to bulk-select or deselect all tools from a server.
 * @param props.className - Optional CSS classes for styling.
 * @param props.maxHeight - Optional maxHeight for the scrollable container.
 * @author Maruf Bepary
 */
export function ToolPickerList({
  servers = [],
  selectedTools,
  onToggleTool,
  onBulkSelect,
  onBulkSelectBatch,
  className,
  maxHeight,
  excludedInternalToolIds,
  onSelectedCountChange,
}: ToolPickerListProps) {
  const [search, setSearch] = useState("");
  const [serverContent, setServerContent] = useState<
    Record<string, ServerContentState>
  >({});
  const [expandedServers, setExpandedServers] = useState<Set<string>>(
    new Set(),
  );
  const inFlightServersRef = useRef<Set<string>>(new Set());
  const fetchedServersRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchServerContent = useCallback(
    async (server: McpServer | PublicMcpServer) => {
      if (inFlightServersRef.current.has(server.id)) return;
      inFlightServersRef.current.add(server.id);
      fetchedServersRef.current.add(server.id);

      setServerContent((prev) => ({
        ...prev,
        [server.id]: { tools: [], loading: true, error: null },
      }));

      try {
        const res = await discoverMcpServerTools(server.id);
        if (!mountedRef.current) return;
        if (!res.ok) {
          setServerContent((prev) => ({
            ...prev,
            [server.id]: {
              tools: [],
              loading: false,
              error: res.error.message || "Failed to load",
            },
          }));
          return;
        }

        setServerContent((prev) => ({
          ...prev,
          [server.id]: { tools: res.value.tools, loading: false, error: null },
        }));
      } catch (err) {
        if (!mountedRef.current) return;
        setServerContent((prev) => ({
          ...prev,
          [server.id]: {
            tools: [],
            loading: false,
            error: err instanceof Error ? err.message : "Failed to load",
          },
        }));
      } finally {
        inFlightServersRef.current.delete(server.id);
      }
    },
    [],
  );

  const enabledServers = useMemo(
    () => servers.filter((server) => server.enabled),
    [servers],
  );

  useEffect(() => {
    for (const server of enabledServers) {
      if (
        !fetchedServersRef.current.has(server.id) &&
        !inFlightServersRef.current.has(server.id)
      ) {
        fetchServerContent(server);
      }
    }
  }, [enabledServers, fetchServerContent]);

  const handleToggleTool = useCallback(
    (serverId: string, toolName: string) => {
      if (serverId !== "internal" && selectedTools.has(`${serverId}:tool:*`)) {
        const remaining = (serverContent[serverId]?.tools ?? [])
          .map((t) => t.name)
          .filter((name) => name !== toolName);
        onBulkSelect(serverId, [], false);
        if (remaining.length > 0) {
          onBulkSelect(serverId, remaining, true);
        }
        return;
      }
      onToggleTool(serverId, toolName);
    },
    [onBulkSelect, onToggleTool, serverContent, selectedTools],
  );

  const toggleExpand = (serverId: string) => {
    setExpandedServers((prev) => {
      const next = new Set(prev);
      if (next.has(serverId)) {
        next.delete(serverId);
      } else {
        next.add(serverId);
      }
      return next;
    });
  };

  const filteredServers = useMemo(() => {
    if (!search) return enabledServers;
    return enabledServers.filter((server) => {
      const matchesServerName = server.name
        .toLowerCase()
        .includes(search.toLowerCase());
      const content = serverContent[server.id];
      const matchesTools = content?.tools.some(
        (t) =>
          t.name.toLowerCase().includes(search.toLowerCase()) ||
          t.description?.toLowerCase().includes(search.toLowerCase()),
      );
      return matchesServerName || matchesTools;
    });
  }, [enabledServers, search, serverContent]);

  const availableInternalTools = useMemo(
    () =>
      excludedInternalToolIds?.length
        ? PICKER_INTERNAL_TOOLS.filter(
            (tool) => !excludedInternalToolIds.includes(tool.id),
          )
        : PICKER_INTERNAL_TOOLS,
    [excludedInternalToolIds],
  );

  const allDiscoveredTools = useMemo(() => {
    const mcpTools = enabledServers.flatMap((s) =>
      (serverContent[s.id]?.tools || []).map((t) => ({
        serverId: s.id,
        toolName: t.name,
      })),
    );
    return [
      ...availableInternalTools.map((tool) => ({
        serverId: "internal",
        toolName: tool.toolName,
      })),
      ...mcpTools,
    ];
  }, [availableInternalTools, enabledServers, serverContent]);

  const selectedCount = useMemo(() => {
    return allDiscoveredTools.filter((t) =>
      t.serverId === "internal"
        ? selectedTools.has(`internal:tool:${t.toolName}`)
        : selectedTools.has(`${t.serverId}:tool:${t.toolName}`) ||
          selectedTools.has(`${t.serverId}:tool:*`),
    ).length;
  }, [allDiscoveredTools, selectedTools]);

  useEffect(() => {
    if (!onSelectedCountChange) return;
    const allServersLoaded = enabledServers.every(
      (server) =>
        serverContent[server.id] !== undefined &&
        !serverContent[server.id].loading,
    );
    if (allServersLoaded) {
      onSelectedCountChange(selectedCount);
    }
  }, [enabledServers, onSelectedCountChange, selectedCount, serverContent]);

  const isAllSelected =
    allDiscoveredTools.length > 0 &&
    selectedCount === allDiscoveredTools.length;

  const toggleAll = () => {
    const shouldSelect = !isAllSelected;
    const groups = [
      {
        serverId: "internal",
        toolNames: availableInternalTools.map((tool) => tool.toolName),
      },
      ...enabledServers.flatMap((s) => {
        const tools = serverContent[s.id]?.tools;
        return tools
          ? [{ serverId: s.id, toolNames: tools.map((t) => t.name) }]
          : [];
      }),
    ];

    if (onBulkSelectBatch) {
      onBulkSelectBatch(groups, shouldSelect);
      return;
    }

    for (const group of groups) {
      onBulkSelect(group.serverId, group.toolNames, shouldSelect);
    }
  };

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col gap-3", className)}>
      <div className="relative shrink-0">
        <Search className="text-muted-foreground absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
        <Input
          placeholder="Search tools and resources..."
          className="pl-9"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <ToolPickerListHeader
        isAllSelected={isAllSelected}
        selectedCount={selectedCount}
        totalCount={allDiscoveredTools.length}
        onToggleAll={toggleAll}
        disabled={allDiscoveredTools.length === 0}
      />

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1"
        style={maxHeight ? { maxHeight } : undefined}
      >
        <div className="space-y-4">
          <InternalToolsSection
            search={search}
            isExpanded={expandedServers.has("internal")}
            selectedTools={selectedTools}
            excludedInternalToolIds={excludedInternalToolIds}
            onToggleExpand={() => toggleExpand("internal")}
            onToggleTool={onToggleTool}
            onBulkSelect={onBulkSelect}
          />

          {shouldShowNoToolsFound(
            filteredServers.length,
            search,
            availableInternalTools,
          ) && (
            <div className="text-muted-foreground py-8 text-center">
              No tools found matching &quot;{search}&quot;
            </div>
          )}

          {filteredServers.map((server) => (
            <ServerToolsSection
              key={server.id}
              server={server}
              content={serverContent[server.id]}
              search={search}
              isExpanded={expandedServers.has(server.id) || search.length > 0}
              selectedTools={selectedTools}
              onToggleExpand={() => toggleExpand(server.id)}
              onRetry={() => fetchServerContent(server)}
              onToggleTool={handleToggleTool}
              onBulkSelect={onBulkSelect}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
