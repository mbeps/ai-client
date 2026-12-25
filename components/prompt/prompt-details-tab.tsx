"use client";

import { Save } from "lucide-react";
import { PromptMetadataFields } from "@/components/prompt/prompt-metadata-fields";
import { Button } from "@/components/ui/button";
import { LoadingSwap } from "@/components/ui/loading-swap";
import type { PromptDetailsTabProps } from "@/types/components/prompt/prompt-details-tab";

/**
 * Prompt details tab for editing prompt title and shortcut.
 *
 * @author Maruf Bepary
 */
export function PromptDetailsTab({
  form,
  isSubmitting,
  disabled = false,
}: PromptDetailsTabProps) {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h3 className="text-lg font-semibold">Details</h3>
        <p className="text-muted-foreground text-sm">
          Modify the prompt title and slash command shortcut.
        </p>
      </div>

      <PromptMetadataFields form={form} disabled={disabled} />

      {!disabled && (
        <div className="flex items-center gap-3 pt-2">
          <Button
            type="submit"
            disabled={isSubmitting || !form.formState.isDirty}
          >
            <LoadingSwap isLoading={Boolean(isSubmitting)}>
              <div className="flex items-center">
                <Save className="mr-2 h-4 w-4" />
                Save Changes
              </div>
            </LoadingSwap>
          </Button>
        </div>
      )}
    </div>
  );
}
