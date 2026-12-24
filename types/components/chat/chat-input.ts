import type { Attachment } from "@/types/attachment/attachment";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";
import type { Message } from "@/types/message/message";
import type { PromptMode } from "@/types/prompt/prompt";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Snapshot of the composer's live model and tool selections, reported to parent
 * containers so widget follow-ups mirror the active composer state.
 */
export interface ChatComposerSelections {
  modelId: string;
  serverIds: string[];
  selectedTools: string[];
  kbIds: string[];
  skillIds: string[];
  subagentsEnabled: boolean;
  subagentModelId?: string;
  subagentIds: string[];
  reasoningEffort: ReasoningEffort;
  approvalMode: ApprovalMode;
}

/**
 * Props for the ChatInput component.
 * Defines behavior callbacks and UI configuration for message input.
 */
export interface ChatInputProps {
  /** Optional chat session identifier for persisting user tool choices. */
  chatId?: string;
  onCompact?: (modelId?: string) => void | Promise<void>;
  isCompacting?: boolean;

  /**
   * Callback invoked when user submits a message with content, attachments,
   * model selection, MCP tools, knowledgebases, and skills.
   */
  onSend: (
    content: string,
    attachments: Attachment[],
    model: string,
    selectedServerIds: string[],
    selectedTools: string[],
    selectedPromptId?: string | string[],
    selectedAssistantId?: string,
    selectedKnowledgebases?: string[],
    selectedSkillIds?: string[],
    subagentsEnabled?: boolean,
    subagentModelId?: string,
    reasoningEffort?: ReasoningEffort,
    subagentIds?: string[],
    approvalMode?: ApprovalMode,
    onOptimisticMessage?: () => void,
  ) => unknown;

  /** Optional callback for cancellation (e.g., when used as an edit form). */
  onCancel?: () => void;

  /** If true, input is disabled and send button shows stop icon. */
  isLoading?: boolean;

  /** Callback to stop an in-progress generation (e.g., from useStreamResponse). */
  onStop?: () => void;

  /** Available MCP servers for tool selection; if omitted, tools section is hidden. */
  servers?: (McpServer | PublicMcpServer)[];

  /** Initial content for the textarea. */
  initialValue?: string;

  /** Initial model ID to select. */
  initialModelId?: string;

  /** Initial attachments to display. */
  initialAttachments?: Attachment[];

  /** Initial MCP server IDs to select. */
  initialSelectedServerIds?: string[];

  /**
   * Initial tool identifiers to select.
   * Defaults to DEFAULT_ENABLED_TOOLS (e.g., internal tools such as Canvas).
   *
   * @decision Architecture Approach 1 - Active by default tools: internal tools are
   * pre-selected on initialisation, allowing immediate use without manual user activation.
   */
  initialSelectedTools?: readonly string[] | string[];

  /** Initial prompt ID or IDs if editing a slash-command message. */
  initialSelectedPromptId?: string | string[];

  /** Initial assistant ID if editing a message that used an assistant mention. */
  initialSelectedAssistantId?: string;

  /** Initial knowledgebase IDs to select. */
  initialSelectedKbs?: string[];

  /** Initial skill IDs to select. */
  initialSelectedSkillIds?: string[];

  /** Callback invoked when the user toggles a knowledge base selection. */
  onKnowledgebaseChange?: (kbIds: string[]) => void;

  /** Assistant ID bound to the chat, if any, to disable @ mentions. */
  activeChatAssistantId?: string | null;

  /** If true, allows triggering assistant mentions (@). */
  canMentionAssistant?: boolean;

  /** ID of the project the chat belongs to, for prompt scoping. */
  projectId?: string | null;

  /** ID of the assistant the chat is bound to, for prompt scoping. */
  assistantId?: string | null;

  /** Global prompt mode for this scope. */
  promptMode?: PromptMode;

  /** Allowed global prompt IDs when promptMode is 'specific'. */
  promptIds?: string[];

  /** Skill mode for this scope ('dynamic' | 'none' | 'specific'). */
  skillMode?: "dynamic" | "none" | "specific";

  /** Allowed specific skill IDs when skillMode is 'specific'. */
  skillIds?: string[];

  /** Custom label for the submit button (defaults to "Send" icon). */
  submitLabel?: string;

  /** Active thread messages for live context token usage calculation. */
  thread?: Message[];

  /** Optional system prompt for live context token usage calculation. */
  systemPrompt?: string;

  /** Initial subagents enabled state. */
  initialSubagentsEnabled?: boolean;

  /** Initial worker subagent model ID. */
  initialSubagentModelId?: string;

  /** Initial selected subagent IDs. */
  initialSubagentIds?: readonly string[] | string[];

  /** Initial reasoning effort level for reasoning-capable models. */
  initialReasoningEffort?: ReasoningEffort;

  /** Initial per-chat tool execution approval mode. */
  initialApprovalMode?: ApprovalMode;

  /** Optional custom class name applied to container. */
  className?: string;

  /** Optional custom placeholder for textarea. */
  placeholder?: string;

  /** Optional accessible label for the textarea. */
  textareaAriaLabel?: string;

  /**
   * When true, hides attachments, tools, KB, skills, mentions, and subagent controls
   * while keeping model, reasoning, approval mode, context pill, and send/stop.
   */
  minimalMode?: boolean;

  /** Internal tool IDs to hide from the tool picker (e.g. canvas/interactive UI in narrow sidebars). */
  excludedInternalToolIds?: readonly string[];

  /** Callback invoked when composer model, tool, KB, skill, or subagent selections change. */
  onSelectionsChange?: (selections: ChatComposerSelections) => void;
}
