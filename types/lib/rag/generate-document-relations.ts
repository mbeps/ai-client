export interface GenerateDocumentRelationsParams {
  doc: {
    id: string;
    kbId: string;
    name?: string;
    documentType?: string;
    summary?: string;
    keyEntities?: string[] | null;
  };
  userId: string;
  onError?: (reason: string) => void;
}
