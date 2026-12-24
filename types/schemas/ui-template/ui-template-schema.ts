import type { z } from "zod";
import type {
  createUiTemplateSchema,
  updateUiTemplateSchema,
} from "@/schemas/ui-template/ui-template-schema";

export type CreateUiTemplateInput = z.infer<typeof createUiTemplateSchema>;

export type UpdateUiTemplateInput = z.infer<typeof updateUiTemplateSchema>;
