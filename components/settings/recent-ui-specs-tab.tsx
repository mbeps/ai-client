"use client";

import { BookmarkPlus, Check, Eye, EyeOff, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { listRecentUiSpecs } from "@/actions/ui-templates/ui-template-actions";
import {
  clearUiTemplateLiveCache,
  DynamicUIBlock,
} from "@/components/chat/generative-ui/dynamic-ui-block";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ROUTES } from "@/config/routes";
import { quickSaveUiTemplate } from "@/lib/generative-ui/quick-save-ui-template";
import type { RecentUiSpecItem } from "@/types/ui-template/ui-template";

/**
 * Lazy-loaded Settings tab displaying deduplicated recent inline UI specs
 * discovered directly from assistant messages, with 1-click Save as Template.
 */
export function RecentUiSpecsTab() {
  const [items, setItems] = useState<RecentUiSpecItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [openHashes, setOpenHashes] = useState<Set<string>>(() => new Set());
  const [savingHash, setSavingHash] = useState<string | null>(null);
  const [savedHashes, setSavedHashes] = useState<Set<string>>(() => new Set());

  const loadRecent = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await listRecentUiSpecs();
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setItems(result.value);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRecent();
  }, [loadRecent]);

  const handleTogglePreview = useCallback((hash: string) => {
    setOpenHashes((prev) => {
      const next = new Set(prev);
      if (next.has(hash)) {
        next.delete(hash);
      } else {
        next.add(hash);
      }
      return next;
    });
  }, []);

  const handleQuickSave = useCallback(async (item: RecentUiSpecItem) => {
    setSavingHash(item.hash);
    try {
      const saved = await quickSaveUiTemplate(item.previewSpec);
      if (saved) {
        clearUiTemplateLiveCache();
        setSavedHashes((prev) => new Set(prev).add(item.hash));
      }
    } finally {
      setSavingHash(null);
    }
  }, []);

  if (isLoading) {
    return (
      <div className="text-muted-foreground flex items-center justify-center gap-2 py-12 text-sm">
        <Loader2 className="size-4 animate-spin" />
        Scanning recent chats...
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">No recent UI specs found</CardTitle>
          <CardDescription>
            Generate an Interactive UI widget in any chat to see it here and
            promote it into a reusable saved template.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3">
      {items.map((item) => {
        const isPreviewOpen = openHashes.has(item.hash);
        const isSaving = savingHash === item.hash;
        const isSaved = savedHashes.has(item.hash);
        return (
          <Card key={item.hash}>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <CardTitle className="font-mono text-sm font-semibold">
                    {item.hash}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Generated {new Date(item.createdAt).toLocaleString()} ·{" "}
                    <Link
                      href={ROUTES.CHATS.detail(item.chatId)}
                      className="text-primary hover:underline"
                    >
                      Open chat
                    </Link>
                  </CardDescription>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleTogglePreview(item.hash)}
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
                    type="button"
                    size="sm"
                    disabled={isSaving || isSaved}
                    onClick={() => void handleQuickSave(item)}
                    className="h-8 gap-1.5 text-xs"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        Saving...
                      </>
                    ) : isSaved ? (
                      <>
                        <Check className="size-3.5" />
                        Saved
                      </>
                    ) : (
                      <>
                        <BookmarkPlus className="size-3.5" />
                        Save as Template
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </CardHeader>

            {isPreviewOpen && (
              <CardContent className="border-t pt-4">
                <DynamicUIBlock
                  rawSpec={item.previewSpec}
                  hideSaveButton
                  className="my-0"
                />
              </CardContent>
            )}
          </Card>
        );
      })}
    </div>
  );
}
