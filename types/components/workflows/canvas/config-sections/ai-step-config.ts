import type { Agent } from "@/types/agent/agent";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { Skill } from "@/types/skill/skill";
import type {
  AiStepNodeData,
  WorkflowCanvasConfig,
} from "@/types/workflows/workflow";

/** Props for {@link AiStepConfig}. */
export interface AiStepConfigProps {
  data: AiStepNodeData;
  canvasConfig?: WorkflowCanvasConfig;
  mcpServers: McpServer[];
  knowledgebases?: Knowledgebase[];
  skills?: Skill[];
  agents?: Agent[];
  onChange: (updates: Partial<AiStepNodeData>) => void;
}
