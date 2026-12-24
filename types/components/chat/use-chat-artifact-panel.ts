import type {
  FILES_TAB_ID,
  FORKS_TAB_ID,
  NEW_TAB_ID,
} from "@/components/chat/use-chat-artifact-panel";
import type { ScratchpadFile } from "@/types/actions/subagents/get-scratchpad";
import type { ArtifactData } from "@/types/artifact/artifact-data";

/**
 * Discriminated union representing a tab open in the chat right sidebar.
 * Extend this union when adding non-canvas tabs (e.g. context inspector).
 */
export type ChatPanelTab =
  | { id: string; kind: "artifact"; artifact: ArtifactData }
  | { id: typeof FORKS_TAB_ID; kind: "forks" }
  | { id: typeof FILES_TAB_ID; kind: "files" }
  | { id: typeof NEW_TAB_ID; kind: "new" }
  | {
      id: string;
      kind: "scratchpad";
      file: ScratchpadFile;
      messageId: string;
      chatId?: string;
    }
  | {
      id: string;
      kind: "subagent";
      toolCallId: string;
      messageId?: string;
      chatId?: string;
      label: string;
    };
