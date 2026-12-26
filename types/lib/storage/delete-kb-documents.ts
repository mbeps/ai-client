/** Reference to a deleted knowledge base document used for S3 and vector cleanup. */
export interface DeletedKbDocumentRef {
  id: string;
  kbId: string;
  s3Key: string;
  mimeType: string;
  status: string;
}
