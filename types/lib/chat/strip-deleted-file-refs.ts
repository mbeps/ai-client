/** Serialized message metadata and content to inspect for deleted file references. */
export interface StripDeletedFileRefsInput {
  metadata: string | null;
  content: string | null;
}

/** Identifier for the deleted file whose references should be stripped. */
export interface StripDeletedFileRefsTarget {
  attachmentId?: string;
  url?: string;
}

/** Updated message fields and change flags after stripping deleted file references. */
export interface StripDeletedFileRefsResult {
  metadata: string | null;
  content: string | null;
  metadataChanged: boolean;
  contentChanged: boolean;
}
