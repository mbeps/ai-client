"use client";

import { ArrowLeft, Loader2, Save, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  deleteUiTemplate,
  updateUiTemplate,
} from "@/actions/ui-templates/ui-template-actions";
import {
  clearUiTemplateLiveCache,
  DynamicUIBlock,
} from "@/components/chat/generative-ui/dynamic-ui-block";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ROUTES } from "@/config/routes";
import { extractStateKeySummary } from "@/lib/generative-ui/template-utils";
import { scrubDefaultStateValues } from "@/schemas/ui-template/ui-template-schema";
import type { UiTemplateDetailViewProps } from "@/types/components/settings/ui-template-detail-view";

const BACK_HREF = `${ROUTES.SETTINGS.INTERACTIVE_UI.path}?tab=saved`;

/**
 * Sanitizes a UI template name into a lowercase hyphenated slug.
 */
function sanitizeSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "");
}

/**
 * Dedicated detail page view for editing a saved UI template, inspecting its
 * live rendered preview, toggling enabled status, and deleting it.
 */
export function UiTemplateDetailView({ template }: UiTemplateDetailViewProps) {
  const router = useRouter();
  const [name, setName] = useState(template.name);
  const [description, setDescription] = useState(template.description);
  const [enabled, setEnabled] = useState(template.enabled);
  const [clearDefaults, setClearDefaults] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  const effectiveDefaultState = useMemo(
    () =>
      clearDefaults
        ? scrubDefaultStateValues(template.defaultState ?? {})
        : (template.defaultState ?? {}),
    [clearDefaults, template.defaultState],
  );
  const stateKeySummary = useMemo(
    () => extractStateKeySummary(effectiveDefaultState),
    [effectiveDefaultState],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = sanitizeSlug(name).replace(/-+$/, "");
    const cleanDescription = description.trim();
    if (!cleanName || !cleanDescription) {
      toast.error("Template name and description are required.");
      return;
    }

    setIsSaving(true);
    try {
      const result = await updateUiTemplate(template.id, {
        name: cleanName,
        description: cleanDescription,
        enabled,
        defaultState: effectiveDefaultState,
      });

      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }

      clearUiTemplateLiveCache();
      setName(result.value.name);
      setDescription(result.value.description);
      setEnabled(result.value.enabled);
      setClearDefaults(false);
      toast.success(`Updated template "${result.value.name}"`);
      router.refresh();
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = useCallback(async () => {
    const result = await deleteUiTemplate(template.id);
    if (!result.ok) {
      toast.error(result.error.message);
      return;
    }
    clearUiTemplateLiveCache();
    toast.success(`Deleted template "${template.name}"`);
    router.push(BACK_HREF);
    router.refresh();
  }, [router, template.id, template.name]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground -ml-2 h-8 gap-1.5 px-2 text-xs"
          >
            <Link href={BACK_HREF}>
              <ArrowLeft className="size-3.5" />
              Back to Saved Templates
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-semibold tracking-tight">
              {name || template.name}
            </h1>
            <Badge variant={enabled ? "secondary" : "outline"}>
              {enabled ? "Enabled" : "Disabled"}
            </Badge>
          </div>
          <p className="text-muted-foreground text-sm">
            Edit template metadata, inspect its live preview, or delete it.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="text-destructive hover:text-destructive h-8 gap-1.5 text-xs"
          onClick={() => setIsDeleteOpen(true)}
        >
          <Trash2 className="size-3.5" />
          Delete Template
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Template Details</CardTitle>
            <CardDescription className="text-xs">
              Referenced in chats using{" "}
              <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">
                {"$use"}
              </code>{" "}
              with the slug below.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="ui-template-name">Name (slug)</Label>
                <Input
                  id="ui-template-name"
                  placeholder="email-draft"
                  value={name}
                  onChange={(e) => setName(sanitizeSlug(e.target.value))}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ui-template-description">Description</Label>
                <Textarea
                  id="ui-template-description"
                  placeholder="When the user asks to draft or compose an email"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <div className="space-y-0.5">
                  <Label
                    htmlFor="ui-template-enabled"
                    className="text-sm font-medium"
                  >
                    Enabled
                  </Label>
                  <p className="text-muted-foreground text-xs">
                    Include this template in the assistant prompt catalog.
                  </p>
                </div>
                <Switch
                  id="ui-template-enabled"
                  checked={enabled}
                  onCheckedChange={setEnabled}
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <div className="space-y-0.5">
                  <Label
                    htmlFor="ui-template-clear-defaults"
                    className="text-sm font-medium"
                  >
                    Clear default state values
                  </Label>
                  <p className="text-muted-foreground text-xs">
                    Keeps parameter keys while stripping text, emails, and
                    arrays.
                  </p>
                </div>
                <Switch
                  id="ui-template-clear-defaults"
                  checked={clearDefaults}
                  onCheckedChange={setClearDefaults}
                />
              </div>

              <div className="text-muted-foreground rounded-md border border-dashed px-3 py-2 text-xs">
                <span className="text-foreground font-medium">State keys:</span>{" "}
                <span className="font-mono">{stateKeySummary}</span>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? (
                    <>
                      <Loader2 className="mr-1.5 size-4 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save className="mr-1.5 size-4" />
                      Save Changes
                    </>
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Live Preview</CardTitle>
            <CardDescription className="text-xs">
              Rendered from the saved declarative UI spec.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DynamicUIBlock
              rawSpec={template.spec}
              hideSaveButton
              className="my-0"
            />
          </CardContent>
        </Card>
      </div>

      <DeleteConfirmDialog
        isOpen={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        onConfirm={handleConfirmDelete}
        title="Delete UI template?"
        description={`Delete "${template.name}"? Existing chats that already used this template will continue rendering from their saved snapshots.`}
      />
    </div>
  );
}
