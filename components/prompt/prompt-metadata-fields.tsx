"use client";

import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import type { PromptMetadataFieldsProps } from "@/types/components/prompt/prompt-metadata-fields";

/**
 * Shared Title and Slash Command Shortcut form fields for prompt creation and editing.
 */
export function PromptMetadataFields({
  form,
  disabled = false,
}: PromptMetadataFieldsProps) {
  return (
    <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
      <FormField
        control={form.control}
        name="title"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Title</FormLabel>
            <FormControl>
              <Input
                placeholder="Code Review Expert"
                disabled={disabled}
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="shortcut"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Shortcut</FormLabel>
            <FormControl>
              <div className="flex items-center">
                <div className="bg-muted text-muted-foreground flex h-10 w-10 items-center justify-center rounded-l-md border border-r-0 font-mono">
                  /
                </div>
                <Input
                  placeholder="brief"
                  className="rounded-l-none font-mono"
                  disabled={disabled}
                  {...field}
                />
              </div>
            </FormControl>
            <FormDescription>
              The trigger command. Only letters, numbers, <code>.</code>,{" "}
              <code>-</code>, and <code>_</code> allowed.
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  );
}
