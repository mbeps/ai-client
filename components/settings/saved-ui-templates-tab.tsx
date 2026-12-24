"use client";

import {
  AlertTriangle,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  deleteUiTemplate,
  listUiTemplates,
  updateUiTemplate,
} from "@/actions/ui-templates/ui-template-actions";
import {
  clearUiTemplateLiveCache,
  DynamicUIBlock,
} from "@/components/chat/generative-ui/dynamic-ui-block";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { ROUTES } from "@/config/routes";
import { MAX_UI_TEMPLATE_CATALOG_ITEMS } from "@/config/ui-templates";
import { extractStateKeySummary } from "@/lib/generative-ui/template-utils";
import type { UiTemplateItem } from "@/types/ui-template/ui-template";

/**
 * Settings tab for managing user-saved Interactive UI templates: preview,
 * enable/disable toggle, edit metadata/defaults, delete confirmation, and
 * warning banner when enabled count exceeds the catalog prompt cap.
 */
export function SavedUiTemplatesTab() {
  const [templates, setTemplates] = useState<UiTemplateItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [openPreviewIds, setOpenPreviewIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [deletingTemplate, setDeletingTemplate] =
    useState<UiTemplateItem | null>(null);

  const loadTemplates = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await listUiTemplates();
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setTemplates(result.value);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const enabledCount = templates.filter((t) => t.enabled).length;

  const handleTogglePreview = useCallback((id: string) => {
    setOpenPreviewIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleToggleEnabled = useCallback(async (item: UiTemplateItem) => {
    const nextEnabled = !item.enabled;
    setTemplates((prev) =>
      prev.map((row) =>
        row.id === item.id ? { ...row, enabled: nextEnabled } : row,
      ),
    );
    const result = await updateUiTemplate(item.id, { enabled: nextEnabled });
    if (!result.ok) {
      setTemplates((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, enabled: item.enabled } : row,
        ),
      );
      toast.error(result.error.message);
      return;
    }
    clearUiTemplateLiveCache();
    setTemplates((prev) =>
      prev.map((row) => (row.id === item.id ? result.value : row)),
    );
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    if (!deletingTemplate) return;
    const result = await deleteUiTemplate(deletingTemplate.id);
    if (!result.ok) {
      toast.error(result.error.message);
      return;
    }
    clearUiTemplateLiveCache();
    setTemplates((prev) =>
      prev.filter((row) => row.id !== deletingTemplate.id),
    );
    toast.success(`Deleted template "${deletingTemplate.name}"`);
  }, [deletingTemplate]);

  if (isLoading) {
    return (
      <div className="text-muted-foreground flex items-center justify-center gap-2 py-12 text-sm">
        <Loader2 className="size-4 animate-spin" />
        Loading saved templates...
      </div>
    );
  }

  if (templates.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">No saved UI templates yet</CardTitle>
          <CardDescription>
            Render an Interactive UI block in chat or Canvas, then click{" "}
            <span className="text-foreground font-medium">
              Save as Template
            </span>
            . You can also browse previously generated specs in the Recent tab.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {enabledCount > MAX_UI_TEMPLATE_CATALOG_ITEMS && (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" />
          <AlertTitle>Catalog prompt limit exceeded</AlertTitle>
          <AlertDescription>
            You have {enabledCount} enabled templates, but only the{" "}
            {MAX_UI_TEMPLATE_CATALOG_ITEMS} most recently used are advertised to
            the assistant in each turn. Disable unused templates to keep the
            right ones active.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-3">
        {templates.map((item) => {
          const isPreviewOpen = openPreviewIds.has(item.id);
          return (
            <Card key={item.id}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="font-mono text-sm font-semibold">
                        {item.name}
                      </CardTitle>
                      <Badge variant={item.enabled ? "secondary" : "outline"}>
                        {item.enabled ? "Enabled" : "Disabled"}
                      </Badge>
                    </div>
                    <CardDescription className="text-xs leading-relaxed">
                      {item.description}
                    </CardDescription>
                    <p className="text-muted-foreground text-xs">
                      State keys:{" "}
                      <span className="font-mono">
                        {extractStateKeySummary(item.defaultState)}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Switch
                      aria-label={`Toggle ${item.name}`}
                      checked={item.enabled}
                      onCheckedChange={() => void handleToggleEnabled(item)}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleTogglePreview(item.id)}
                      className="h-8 gap-1.5 text-xs"
                    >
                      {isPreviewOpen ? (
                        <>
                          <EyeOff className="size-3.5" />
                          Hide
                        </>
                      ) : (
                        <>
                          <Eye className="size-3.5" />
                          Preview
                        </>
                      )}
                    </Button>
                    <Button
                      asChild
                      variant="outline"
                      size="icon"
                      aria-label={`Edit ${item.name}`}
                      className="size-8"
                    >
                      <Link
                        href={ROUTES.SETTINGS.INTERACTIVE_UI.detail(item.id)}
                      >
                        <Pencil className="size-3.5" />
                      </Link>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={`Delete ${item.name}`}
                      className="text-destructive hover:text-destructive size-8"
                      onClick={() => setDeletingTemplate(item)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </CardHeader>

              {isPreviewOpen && (
                <CardContent className="border-t pt-4">
                  <DynamicUIBlock
                    rawSpec={item.spec}
                    hideSaveButton
                    className="my-0"
                  />
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>

      <DeleteConfirmDialog
        isOpen={deletingTemplate !== null}
        onClose={() => setDeletingTemplate(null)}
        onConfirm={handleConfirmDelete}
        title="Delete UI template?"
        description={
          deletingTemplate
            ? `Delete "${deletingTemplate.name}"? Existing chats that already used this template will continue rendering from their saved snapshots.`
            : ""
        }
      />
    </div>
  );
}
