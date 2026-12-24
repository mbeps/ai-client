export interface StripDeletedFileRefsInput {
  metadata: string | null;
  content: string | null;
}

export interface StripDeletedFileRefsTarget {
  attachmentId?: string;
  url?: string;
}

export interface StripDeletedFileRefsResult {
  metadata: string | null;
  content: string | null;
  metadataChanged: boolean;
  contentChanged: boolean;
}
