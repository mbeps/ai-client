import type React from "react";
import type { Attachment } from "@/types/attachment/attachment";

/**
 * Represents translation source pane props.
 *
 * @author Maruf Bepary
 */
export interface TranslationSourcePaneProps {
  sourceText: string;
  onSourceTextChange: (text: string) => void;
  attachment: Attachment | null;
  onRemoveAttachment: () => void;
  isVisionModel: boolean;
  isExtracting: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onReset: () => void;
}
