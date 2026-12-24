/**
 * A single message in the server-loaded thread, with presigned attachment URLs.
 * @author Maruf Bepary
 */
export type ThreadAttachment = {
  id: string;
  name: string;
  url: string;
  type: string;
  /** S3 object key — used by the get_file_url tool for on-demand resolution. */
  key: string;
  extractedText?: string | null;
};

/**
 * Represents thread message.
 *
 * @author Maruf Bepary
 */
export type ThreadMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  parentId: string | null;
  metadata: string | null;
  createdAt: Date;
  attachments?: ThreadAttachment[];
};
