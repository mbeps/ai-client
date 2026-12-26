import type { ArtifactData } from "@/types/artifact/artifact-data";
import type { RenderUiNodeData } from "@/types/workflows/workflow";

/** Input parameters for {@link executeRenderUiNode}. */
export interface ExecuteRenderUiNodeParams {
  runId: string;
  nodeId: string;
  nodeName: string;
  stepIndex: number;
  userId: string;
  /** Workflow owner whose UI templates are resolved. Defaults to `userId`. */
  configOwnerId?: string;
  data: RenderUiNodeData;
  context: Record<string, unknown>;
  currentOutputAttachmentIds: string[];
}

/** Result returned by {@link executeRenderUiNode}. */
export type ExecuteRenderUiNodeResult =
  | {
      status: "completed";
      summary: string;
      artifact: ArtifactData;
      outputAttachmentId?: string;
      currentOutputAttachmentIds: string[];
      state: Record<string, unknown>;
    }
  | {
      status: "failed";
      errorMessage: string;
    };
