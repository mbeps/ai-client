/**
 * Result record representation of an attachment duplicated during turn branching.
 *
 * @author Maruf Bepary
 */
export type CloneAttachmentResult = {
  id: string;
  sourceId?: string;
  key: string;
  name: string;
  mimeType: string;
  size: number;
  extractedText: string | null;
};
