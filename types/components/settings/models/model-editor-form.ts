import type { AiModelRow } from "@/types/provider/ai-model-row";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";

export type ModelEditorFormProps = {
  model?: AiModelRow | null;
  providers: AiProviderRow[];
  onSuccess?: () => void;
  onDelete?: () => Promise<void> | void;
  isDeleting?: boolean;
};
