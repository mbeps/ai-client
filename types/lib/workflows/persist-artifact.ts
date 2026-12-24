import type { Attachment } from "@/types/db/chat-schema";

/** Discriminated input for workflow artifact persistence. */
export type PersistArtifactInput =
  | {
      kind: "artifact";
      artifact: Record<string, unknown>;
      stepIndex: number;
    }
  | {
      kind: "download";
      fileContent: string;
      filename: string;
      stepIndex: number;
    };

/** Result of a successful artifact persistence operation. */
export type PersistArtifactResult = {
  outputAttachmentIds: string[];
  attachmentRow: Attachment;
};
