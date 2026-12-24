import type { KnowledgebaseWithCount } from "@/types/actions/knowledgebases/list-knowledgebases";
import type { Attachment } from "@/types/attachment/attachment";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";
import type { Message } from "@/types/message/message";
import type { PromptMode } from "@/types/prompt/prompt";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { SkillMode } from "@/types/schemas/skill/skill-config";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Configuration and callbacks for ChatInput when editing a message.
 *
 * @author Maruf Bepary
 */
export interface UserMessageEditProps {
  initialValue: string;
  initialModelId?: string | null;
  initialAttachments?: Attachment[];
  initialSelectedServerIds?: string[] | null;
  initialSelectedTools?: readonly string[] | string[] | null;
  initialSelectedPromptId?: string | string[] | null;
  initialSelectedAssistantId?: string | null;
  initialSelectedKbs?: string[] | null;
  initialSelectedSkillIds?: string[] | null;
  initialSubagentsEnabled?: boolean | null;
  initialSubagentModelId?: string | null;
  initialSubagentIds?: readonly string[] | string[] | null;
  initialReasoningEffort?: ReasoningEffort | null;
  initialApprovalMode?: ApprovalMode | null;
  servers?: (McpServer | PublicMcpServer)[];
  activeChatAssistantId?: string | null;
  projectId?: string | null;
  assistantId?: string | null;
  promptMode?: PromptMode | null;
  promptIds?: string[];
  skillMode?: SkillMode | null;
  skillIds?: string[];
  thread?: Message[];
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
  ) => void;
  onCancel: () => void;
}

/**
 * Represents user message body props.
 *
 * @author Maruf Bepary
 */
export interface UserMessageBodyProps {
  promptIds: string[];
  prompts: Array<{ id: string; title?: string; shortcut?: string }>;
  selectedSkillIds: string[];
  skills: Array<{ id: string; name: string; displayName?: string }>;
  selectedKbIds: string[];
  knowledgebases: KnowledgebaseWithCount[];
  attachments?: Array<{ id: string; name: string }>;
  assistant?: { id?: string; name: string } | null;
  isEditing: boolean;
  displayContent: string;
  editProps?: UserMessageEditProps;
}
