"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { PICKER_INTERNAL_TOOLS } from "@/config/tools";
import type { PickerInternalTool } from "@/types/config/tools";

/**
 * Represents internal tools section props.
 *
 * @author Maruf Bepary
 */
interface InternalToolsSectionProps {
  search: string;
  isExpanded: boolean;
  selectedTools: Set<string>;
  excludedInternalToolIds?: readonly string[];
  onToggleExpand: () => void;
  onToggleTool: (serverId: string, toolName: string) => void;
  onBulkSelect: (
    serverId: string,
    toolNames: string[],
    select: boolean,
  ) => void;
}

/**
 * Renders the internal tool item component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function InternalToolItem({
  checked,
  onToggle,
  title,
  description,
}: {
  checked: boolean;
  onToggle: () => void;
  title: string;
  description: string;
}) {
  return (
    <label className="group hover:bg-accent flex cursor-pointer items-start gap-2 rounded-md p-2 transition-colors">
      <Checkbox
        checked={checked}
        onCheckedChange={onToggle}
        className="mt-0.5"
      />
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-xs font-medium">{title}</span>
        <span className="text-muted-foreground line-clamp-2 text-[10px]">
          {description}
        </span>
      </div>
    </label>
  );
}

/**
 * Checks whether an internal tool matches the tool picker search query.
 */
function matchesPickerTool(tool: PickerInternalTool, query: string): boolean {
  const lowerQuery = query.toLowerCase();
  return (
    tool.title.toLowerCase().includes(lowerQuery) ||
    tool.description.toLowerCase().includes(lowerQuery) ||
    tool.toolName.toLowerCase().includes(lowerQuery) ||
    tool.keywords.some((kw) => kw.toLowerCase().includes(lowerQuery))
  );
}

/**
 * Collapsible section for toggling internal platform tools (artifacts, memory, interactive UI).
 *
 * @author Maruf Bepary
 */
export function InternalToolsSection({
  search,
  isExpanded,
  selectedTools,
  excludedInternalToolIds,
  onToggleExpand,
  onToggleTool,
  onBulkSelect,
}: InternalToolsSectionProps) {
  const availableTools = excludedInternalToolIds?.length
    ? PICKER_INTERNAL_TOOLS.filter(
        (tool) => !excludedInternalToolIds.includes(tool.id),
      )
    : PICKER_INTERNAL_TOOLS;

  const matchingTools = search
    ? availableTools.filter((tool) => matchesPickerTool(tool, search))
    : availableTools;

  if (matchingTools.length === 0) {
    return null;
  }

  const count = availableTools.filter((tool) =>
    selectedTools.has(tool.id),
  ).length;
  const isAllInternalSelected = count === availableTools.length;
  const allInternalToolNames = availableTools.map((tool) => tool.toolName);

  return (
    <div className="border-primary/20 flex flex-col overflow-hidden rounded-lg border">
      <div className="bg-primary/5 hover:bg-primary/10 flex shrink-0 items-center justify-between p-3 transition-colors">
        <button
          type="button"
          aria-expanded={isExpanded || search.length > 0}
          onClick={onToggleExpand}
          className="flex flex-1 cursor-pointer items-center gap-3 text-left"
        >
          {isExpanded || search.length > 0 ? (
            <ChevronDown className="text-primary h-4 w-4" />
          ) : (
            <ChevronRight className="text-primary h-4 w-4" />
          )}
          <span className="text-primary font-medium">Internal Tools</span>
          {count > 0 && (
            <Badge variant="secondary" className="h-4 px-1 text-[10px]">
              {count} selected
            </Badge>
          )}
        </button>
        <div className="flex items-center gap-2">
          <Checkbox
            checked={isAllInternalSelected}
            onCheckedChange={() =>
              onBulkSelect(
                "internal",
                allInternalToolNames,
                !isAllInternalSelected,
              )
            }
            aria-label="Select all internal tools"
            className="h-4 w-4"
          />
        </div>
      </div>

      {(isExpanded || search.length > 0) && (
        <div className="border-primary/20 bg-card/50 space-y-4 border-t p-3">
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex flex-col gap-1">
                {matchingTools.map((tool) => (
                  <InternalToolItem
                    key={tool.id}
                    checked={selectedTools.has(tool.id)}
                    onToggle={() => onToggleTool("internal", tool.toolName)}
                    title={tool.title}
                    description={tool.description}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
