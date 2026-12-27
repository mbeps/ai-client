import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";

/**
 * Represents tool picker list props.
 *
 * @author Maruf Bepary
 */
export interface ToolPickerListProps {
  servers?: (McpServer | PublicMcpServer)[];
  selectedTools: Set<string>;
  onToggleTool: (serverId: string, toolName: string) => void;
  onBulkSelect: (
    serverId: string,
    toolNames: string[],
    select: boolean,
  ) => void;
  onBulkSelectBatch?: (
    groups: Array<{ serverId: string; toolNames: string[] }>,
    select: boolean,
  ) => void;
  className?: string;
  maxHeight?: string;
  excludedInternalToolIds?: readonly string[];
  onSelectedCountChange?: (count: number) => void;
}
