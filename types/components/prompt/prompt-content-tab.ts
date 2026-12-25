import type { UseFormReturn } from "react-hook-form";
import type { PromptFormValues } from "@/types/components/prompt/prompt-form";

/**
 * Props for the PromptContentTab component.
 *
 * @author Maruf Bepary
 */
export interface PromptContentTabProps {
  form: UseFormReturn<PromptFormValues>;
  placeholderContent?: string;
  isSubmitting?: boolean;
  disabled?: boolean;
}
