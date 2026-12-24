/** Context shared across wrapped MCP tool executions for a single chat turn. */
export interface ToolFilePersistenceContext {
  userId: string;
  stagedAttachmentIds: string[];
  stagedAttachmentKeys: string[];
}
