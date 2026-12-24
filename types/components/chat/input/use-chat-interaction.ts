import type { useChatInputServices } from "@/components/chat/input/use-chat-input-services";
import type { Attachment } from "@/types/attachment/attachment";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";
import type { PromptMode } from "@/types/prompt/prompt";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Represents chat interaction props.
 *
 * @author Maruf Bepary
 */
export interface ChatInteractionProps {
  thread?: import("@/types/message/message").Message[];
  onCompact?: (modelId?: string) => void | Promise<void>;
  chatId?: string;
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
  ) => unknown;
  isLoading?: boolean;
  servers?: (McpServer | PublicMcpServer)[];
  initialAttachments?: Attachment[];
  initialSelectedServerIds?: string[];
  initialSelectedTools?: readonly string[] | string[];
  initialSelectedPromptId?: string | string[];
  initialSelectedAssistantId?: string;
  initialSelectedKbs?: string[];
  initialSelectedSkillIds?: string[];
  initialReasoningEffort?: ReasoningEffort;
  onKnowledgebaseChange?: (kbIds: string[]) => void;
  activeChatAssistantId?: string | null;
  initialSubagentsEnabled?: boolean;
  initialSubagentModelId?: string;
  initialSubagentIds?: readonly string[] | string[];
  initialApprovalMode?: ApprovalMode;
  projectId?: string | null;
  assistantId?: string | null;
  promptMode?: PromptMode;
  promptIds?: string[];
  skillMode?: "dynamic" | "none" | "specific";
  skillIds?: string[];
}

/**
 * Represents use chat interaction options.
 *
 * @author Maruf Bepary
 */
export interface UseChatInteractionOptions {
  props: ChatInteractionProps;
  services: ReturnType<typeof useChatInputServices>;
  input: string;
  setInput: (val: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  canMentionAssistant: boolean;
  reasoningEffort?: ReasoningEffort;
}
