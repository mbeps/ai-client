import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Represents initial chat config.
 */
export interface InitialChatConfig {
  initialModelId: string | undefined;
  initialSubagentsEnabled: boolean;
  initialSubagentModelId: string | undefined;
  initialSubagentIds: string[];
  initialReasoningEffort: ReasoningEffort;
  initialServerIds: string[];
  initialSelectedTools: string[];
  initialKbIds: string[];
  initialSkillIds: string[];
  initialApprovalMode: ApprovalMode;
}
