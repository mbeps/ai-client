import type { z } from "zod";
import type {
  createUiTemplateSchema,
  updateUiTemplateSchema,
} from "@/schemas/ui-template/ui-template-schema";

/** Validated input for creating a new saved UI template. */
export type CreateUiTemplateInput = z.infer<typeof createUiTemplateSchema>;

/** Validated input for updating an existing saved UI template. */
export type UpdateUiTemplateInput = z.infer<typeof updateUiTemplateSchema>;
