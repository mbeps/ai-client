"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Save } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { updateUserSettings } from "@/actions/user-settings/update-user-settings";
import { MarkdownTabEditor } from "@/components/shared/markdown-tab-editor";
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
import { useAppStore } from "@/lib/store/use-app-store";
import { userSettingsSchema } from "@/schemas/user/user-settings";
import type { UserSettingsFormData as UserSettings } from "@/types/schemas/user/user-settings";

/**
 * Represents global prompt form props.
 *
 * @author Maruf Bepary
 */
interface GlobalPromptFormProps {
  initialSettings: Partial<UserSettings>;
}

/**
 * Form component for editing the global system prompt in user settings.
 * Displays a multi-tab editor (Raw, Preview, BlockNote) that prepends to all AI requests for consistent context.
 *
 * @param props.initialSettings - Current user settings containing the global system prompt.
 * @author Maruf Bepary
 */
export function GlobalPromptForm({ initialSettings }: GlobalPromptFormProps) {
  const userSettings = useAppStore((s) => s.userSettings);
  const updateUserSettingsState = useAppStore((s) => s.updateUserSettingsState);
  const form = useForm<UserSettings>({
    resolver: zodResolver(userSettingsSchema),
    defaultValues: {
      globalSystemPrompt:
        userSettings?.globalSystemPrompt ??
        initialSettings.globalSystemPrompt ??
        "",
    },
  });

  const onSubmit = async (values: UserSettings) => {
    try {
      const res = await updateUserSettings(values);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to update settings");
        return;
      }
      updateUserSettingsState(res.value);
      toast.success("Settings updated successfully");
    } catch {
      toast.error("Failed to update settings");
    }
  };

  return (
    <div className="space-y-4">
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <FormField
            control={form.control}
            name="globalSystemPrompt"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Global System Prompt</FormLabel>
                <FormControl>
                  <MarkdownTabEditor
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    placeholder="Enter your global system prompt..."
                    minHeight="min-h-[160px]"
                  />
                </FormControl>
                <FormDescription>
                  This prompt will be prepended to all AI requests, providing a
                  consistent base instruction set.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="flex justify-end">
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              Save Changes
            </Button>
          </div>
        </form>
      </Form>
    </div>
  );
}
