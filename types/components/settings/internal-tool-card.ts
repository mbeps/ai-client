import type { ApprovalMode, ToolPermissionMode } from "@/types/tool/approval";

/**
 * Props for the InternalToolCard component.
 */
export interface InternalToolCardProps {
  /** Tool name as registered with the model. */
  name: string;
  /** Human-readable display name shown prominently. */
  displayName?: string;
  /** One-line summary of what the tool does. */
  description: string;
  /** Effective permission mode for this tool ("auto", "ask", or "block"). */
  approvalMode?: ToolPermissionMode;
  /** Catalogue default approval mode for this tool. */
  defaultApproval?: ApprovalMode;
  /** Prompt-only directives have no executable tool call, so "ask" is omitted. */
  isPromptOnly?: boolean;
  /** Callback invoked when the user changes or resets the permission mode. */
  onToggleApproval?: (
    toolName: string,
    nextApproval: ToolPermissionMode,
  ) => void | Promise<void>;
  /** Whether a permission update is currently in flight. */
  disabled?: boolean;
}
