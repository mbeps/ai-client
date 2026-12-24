import type { Message } from "@/types/message/message";

/** Input metadata used to derive whether an attachment belongs to the user or an agent. */
export interface ClassifyFileOriginInput {
  role?: Message["role"];
  key?: string;
  workflowRunId?: string | null;
}
