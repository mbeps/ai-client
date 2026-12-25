import type { UseFormReturn } from "react-hook-form";
import type { PromptFormValues } from "@/types/components/prompt/prompt-form";

/**
 * Props for the PromptMetadataFields component.
 */
export interface PromptMetadataFieldsProps {
  form: UseFormReturn<PromptFormValues>;
  disabled?: boolean;
}
