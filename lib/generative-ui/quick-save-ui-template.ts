import { toast } from "sonner";
import { createUiTemplate } from "@/actions/ui-templates/ui-template-actions";
import { ERROR_CODE } from "@/lib/error/error-code";
import {
  appendSlugHashSuffix,
  deriveUiTemplateDraft,
  hashUiSpecFence,
} from "@/lib/generative-ui/template-utils";
import type { UiTemplateItem } from "@/types/ui-template/ui-template";

/**
 * Saves a raw `@json-render` UI spec as a reusable template in 1 click by
 * deriving its slug, description, and scrubbed `defaultState`. Retries once
 * with a short hash suffix on slug conflict (`CONFLICT`) and notifies via toast.
 */
export async function quickSaveUiTemplate(
  rawSpec: string,
): Promise<UiTemplateItem | null> {
  const draft = deriveUiTemplateDraft(rawSpec);
  if (!draft) {
    toast.error("Unable to save invalid UI spec.");
    return null;
  }

  const basePayload = {
    description: draft.description,
    spec: rawSpec,
    defaultState: draft.defaultState,
    enabled: true,
  };

  const firstAttempt = await createUiTemplate({
    ...basePayload,
    name: draft.name,
  });
  if (firstAttempt.ok) {
    toast.success(`Saved template "${firstAttempt.value.name}"`);
    return firstAttempt.value;
  }

  if (firstAttempt.error.code !== ERROR_CODE.CONFLICT) {
    toast.error(firstAttempt.error.message);
    return null;
  }

  const fallbackName = appendSlugHashSuffix(
    draft.name,
    hashUiSpecFence(rawSpec),
  );
  const retryAttempt = await createUiTemplate({
    ...basePayload,
    name: fallbackName,
  });
  if (retryAttempt.ok) {
    toast.success(`Saved template "${retryAttempt.value.name}"`);
    return retryAttempt.value;
  }

  if (retryAttempt.error.code === ERROR_CODE.CONFLICT) {
    toast.info(`Template already saved as "${fallbackName}"`);
    return null;
  }

  toast.error(retryAttempt.error.message);
  return null;
}
