"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Save, X } from "lucide-react";
import type { ReactNode } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { MarkdownTabEditor } from "@/components/shared/markdown-tab-editor";
import { ScopeConfigurator } from "@/components/shared/scope-configurator";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { LoadingSwap } from "@/components/ui/loading-swap";
import { PROMPTS } from "@/config/prompts";
import { PromptMetadataFields } from "./prompt-metadata-fields";

/**
 * Validation schema for prompt form schema.
 *
 * @author Maruf Bepary
 */
export const promptFormSchema = z.object({
  title: z
    .string()
    .min(1, "Title is required")
    .max(100, "Title must be less than 100 characters"),
  shortcut: z
    .string()
    .min(1, "Shortcut is required")
    .max(50, "Shortcut must be at most 50 characters")
    .regex(
      /^[a-zA-Z0-9._-]+$/,
      "Only letters, numbers, '.', '-', and '_' are allowed",
    ),
  content: z
    .string()
    .min(1, "Content is required")
    .max(10000, "Content must be less than 10,000 characters"),
  projectIds: z.array(z.string().max(100)).max(100),
  assistantIds: z.array(z.string().max(100)).max(100),
});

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

/**
 * Reusable prompt authoring and editing form.
 * Encapsulates title, slash command shortcut trigger, markdown template body, and entity scoping.
 *
 * @author Maruf Bepary
 */
export function PromptForm({
  defaultValues = { title: "", shortcut: "", content: "" },
  onSubmit,
  onCancel,
  submitLabel = "Save Changes",
  submitIcon = <Save className="mr-2 h-4 w-4" />,
  placeholderContent = PROMPTS.UI.EXAMPLES.PROMPT_CONTENT_PLACEHOLDER_CREATE,
  isSubmitting: externalIsSubmitting,
  defaultProjectId,
  defaultAssistantId,
}: PromptFormProps) {
  const initialProjectIds = defaultProjectId
    ? [defaultProjectId]
    : (defaultValues.projectIds ?? []);
  const initialAssistantIds = defaultAssistantId
    ? [defaultAssistantId]
    : (defaultValues.assistantIds ?? []);

  const form = useForm<PromptFormValues>({
    resolver: zodResolver(promptFormSchema),
    defaultValues: {
      title: defaultValues.title ?? "",
      shortcut: defaultValues.shortcut ?? "",
      content: defaultValues.content ?? "",
      projectIds: initialProjectIds,
      assistantIds: initialAssistantIds,
    },
  });

  const isSubmitting = externalIsSubmitting ?? form.formState.isSubmitting;

  const handleSubmit = (values: PromptFormValues) => {
    return onSubmit(values);
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
        <PromptMetadataFields form={form} />

        <ScopeConfigurator
          projectIds={form.watch("projectIds") ?? []}
          onProjectIdsChange={(ids) =>
            form.setValue("projectIds", ids, { shouldDirty: true })
          }
          assistantIds={form.watch("assistantIds") ?? []}
          onAssistantIdsChange={(ids) =>
            form.setValue("assistantIds", ids, { shouldDirty: true })
          }
          disabled={isSubmitting}
        />

        <FormField
          control={form.control}
          name="content"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Prompt Content</FormLabel>
              <FormControl>
                <MarkdownTabEditor
                  placeholder={placeholderContent}
                  value={field.value}
                  onChange={field.onChange}
                  minHeight="min-h-[300px]"
                />
              </FormControl>
              <FormDescription>
                The instructions that will be injected into your chat.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex items-center gap-3 pt-2">
          {onCancel && (
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              disabled={isSubmitting}
            >
              <X className="mr-2 h-4 w-4" />
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={isSubmitting}>
            <LoadingSwap isLoading={isSubmitting}>
              <div className="flex items-center">
                {submitIcon}
                {submitLabel}
              </div>
            </LoadingSwap>
          </Button>
        </div>
      </form>
    </Form>
  );
}
