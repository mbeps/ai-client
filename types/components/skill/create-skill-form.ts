import type { z } from "zod";
import type { createSkillFormSchema } from "@/components/skill/create-skill-form";

/**
 * Represents create skill form values.
 *
 * @author Maruf Bepary
 */
export type CreateSkillFormValues = z.infer<typeof createSkillFormSchema>;

/**
 * Represents create skill form props.
 *
 * @author Maruf Bepary
 */
export interface CreateSkillFormProps {
  /** Default initial form values */
  defaultValues?: Partial<CreateSkillFormValues>;
  /** Callback fired when the valid form is submitted */
  onSubmit: (values: CreateSkillFormValues) => Promise<void> | void;
  /** Callback fired when the cancel button is clicked */
  onCancel?: () => void;
  /** Whether the creation action is actively running */
  isSubmitting?: boolean;
  /** Pre-populate scope with a specific project */
  defaultProjectId?: string;
  /** Pre-populate scope with a specific assistant */
  defaultAssistantId?: string;
}
