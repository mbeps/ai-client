import type { ReactNode } from "react";
import type { z } from "zod";
import type { promptFormSchema } from "@/components/prompt/prompt-form";

/**
 * Represents prompt form values.
 *
 * @author Maruf Bepary
 */
export type PromptFormValues = z.infer<typeof promptFormSchema>;

/**
 * Represents prompt form props.
 *
 * @author Maruf Bepary
 */
export interface PromptFormProps {
  /** Initial or existing values for form fields */
  defaultValues?: Partial<PromptFormValues>;
  /** Callback fired when the validated form is submitted */
  onSubmit: (values: PromptFormValues) => Promise<void> | void;
  /** Callback fired when user clicks Cancel */
  onCancel?: () => void;
  /** Text for the submission button. Defaults to "Save Changes" */
  submitLabel?: string;
  /** Icon element for the submission button */
  submitIcon?: ReactNode;
  /** Placeholder text for markdown editor */
  placeholderContent?: string;
  /** External submission status flag */
  isSubmitting?: boolean;
  /** Pre-populate scope with a specific project */
  defaultProjectId?: string;
  /** Pre-populate scope with a specific assistant */
  defaultAssistantId?: string;
}
