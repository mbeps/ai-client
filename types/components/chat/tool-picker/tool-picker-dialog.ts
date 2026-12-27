import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";

/**
 * Represents tool picker dialog props.
 *
 * @author Maruf Bepary
 */
export interface ToolPickerDialogProps {
  servers?: (McpServer | PublicMcpServer)[];
  selectedTools: Set<string>;
  onToggleTool: (serverId: string, toolName: string) => void;
  onBulkSelect: (
    serverId: string,
    toolNames: string[],
    select: boolean,
  ) => void;
  supportsTools?: boolean;
  trigger?: React.ReactNode;
  excludedInternalToolIds?: readonly string[];
  onSelectedCountChange?: (count: number) => void;
}
