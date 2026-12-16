"use client";

import { Save } from "lucide-react";
import type { UseFormReturn } from "react-hook-form";
import type { PromptFormValues } from "@/components/prompt/prompt-form";
import { ScopeConfigurator } from "@/components/shared/scope-configurator";
import { Button } from "@/components/ui/button";
import { LoadingSwap } from "@/components/ui/loading-swap";

/**
 * Props for the PromptScopeTab component.
 *
 * @author Maruf Bepary
 */
export interface PromptScopeTabProps {
  form: UseFormReturn<PromptFormValues>;
  isSubmitting?: boolean;
}

/**
 * Prompt scope tab for configuring visibility across projects and assistants.
 *
 * @author Maruf Bepary
 */
export function PromptScopeTab({ form, isSubmitting }: PromptScopeTabProps) {
  const projectIds = form.watch("projectIds") ?? [];
  const agentIds = form.watch("agentIds") ?? [];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h3 className="text-lg font-semibold">Scope & Visibility</h3>
      </div>

      <ScopeConfigurator
        description="Control where this prompt shortcut can be invoked."
        projectIds={projectIds}
        onProjectIdsChange={(ids) =>
          form.setValue("projectIds", ids, { shouldDirty: true })
        }
        agentIds={agentIds}
        onAgentIdsChange={(ids) =>
          form.setValue("agentIds", ids, { shouldDirty: true })
        }
        disabled={isSubmitting}
      />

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
    </div>
  );
}
