import type { McpServer } from "@/types/mcp/mcp-server";

/**
 * Props for the ToolsConfigTab component.
 */
export interface ToolsConfigTabProps {
  mcpServers: McpServer[];
  selectedTools: Set<string>;
  onToggleTool: (serverId: string, toolName: string) => void;
  onBulkSelect: (
    serverId: string,
    toolNames: string[],
    enabled: boolean,
  ) => void;
  onSave: () => Promise<void> | void;
  isSaving?: boolean;
  saveLabel?: string;
  description?: string;
  disabled?: boolean;
}
