import type { Attachment } from "@/types/attachment/attachment";
import type { MentionPromptItem } from "@/types/hooks/chat/use-mention-commands";
import type { UserModelOption } from "@/types/hooks/use-user-models";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { DiscoveredPrompt } from "@/types/mcp/discovered-prompt";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";
import type { Message } from "@/types/message/message";
import type { Prompt } from "@/types/prompt/prompt";
import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { Skill } from "@/types/skill/skill";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Represents chat input toolbar props.
 *
 * @author Maruf Bepary
 */
export interface ChatInputToolbarProps {
  isMobile: boolean;
  hasNoModels: boolean;
  servers?: (McpServer | PublicMcpServer)[];
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  selectedServerIds: Set<string>;
  selectedTools: Set<string>;
  toggleTool: (serverId: string, toolName: string) => void;
  handleBulkSelect: (
    serverId: string,
    toolNames: string[],
    select: boolean,
  ) => void;
  knowledgebases: Knowledgebase[];
  selectedKbs: Set<string>;
  handleToggleKb: (id: string) => void;
  skills: Skill[];
  selectedSkills: Set<string>;
  handleToggleSkill: (id: string) => void;
  prompts: Prompt[];
  mcpPrompts: DiscoveredPrompt[];
  selectedPromptIds: Set<string>;
  handleTogglePrompt: (prompt: MentionPromptItem) => void;
  handleClearPrompts: () => void;
  supportsVision: boolean;
  supportsTools: boolean;
  excludedInternalToolIds?: readonly string[];
  subagentsEnabled: boolean;
  handleOpenSubagents: () => void;
  modelId: string;
  setModelId: (id: string) => void;
  thread: Message[];
  selectedModelObj:
    | UserModelOption
    | {
        contextWindow?: number | null;
        supportsReasoningEffort?: boolean;
        reasoningEffortFormat?: string | null;
        capTools?: boolean | null;
        capReasoning?: boolean | null;
      }
    | null
    | undefined;
  input: string;
  attachments: Attachment[];
  systemPrompt?: string;
  selectedSkillTokens: number;
  availableSkillCount: number;
  memoryTokens?: number;
  activeCanvasTokens?: number;
  projectId?: string | null;
  onCompact?: () => void;
  isCompacting?: boolean;
  canCompact?: boolean;
  onCancel?: () => void;
  isLoading?: boolean;
  onStop?: () => void;
  onSend: () => void;
  submitLabel?: string;
  isSendDisabled: boolean;
  reasoningEffort?: ReasoningEffort;
  onReasoningEffortChange?: (effort: ReasoningEffort) => void;
  approvalMode?: ApprovalMode;
  onToggleApprovalMode?: () => void;
  minimalMode?: boolean;
}
