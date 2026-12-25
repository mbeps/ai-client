/** Context shared across wrapped MCP tool executions for a single chat turn or workflow step. */
export interface ToolFilePersistenceContext {
  userId: string;
  owner?: { kind: "chat" } | { kind: "workflow"; runId: string };
  s3Prefix?: "agent-outputs" | "workflow-outputs";
  stagedAttachmentIds?: string[];
  stagedAttachmentKeys?: string[];
}
