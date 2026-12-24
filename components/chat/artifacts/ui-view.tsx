"use client";

import { AlertCircle, BookmarkPlus, Loader2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import {
  clearUiTemplateLiveCache,
  DynamicUIBlock,
} from "@/components/chat/generative-ui/dynamic-ui-block";
import { useGenerativeUIActions } from "@/components/chat/generative-ui/generative-ui-context";
import { Button } from "@/components/ui/button";
import { parseGenerativeUISpec } from "@/lib/generative-ui/parse-spec";
import { quickSaveUiTemplate } from "@/lib/generative-ui/quick-save-ui-template";
import { parseTemplateRef } from "@/lib/generative-ui/template-utils";

/**
 * Props for the UiView artifact component.
 */
interface UiViewProps {
  artifactId?: string;
  content: string;
}

/**
 * Renders declarative interactive UI artifacts inside the Canvas side panel
 * using in-DOM Shadcn components (no iframe).
 *
 * @param props.artifactId - Optional artifact identifier used to bind active workflow gate state.
 * @param props.content - JSON/JSONL UI spec string to render.
 * @returns Scrollable interactive UI view or an empty-state placeholder.
 */
export function UiView({ artifactId, content }: UiViewProps) {
  const { workflowGate } = useGenerativeUIActions();
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  const handleQuickSave = useCallback(async () => {
    setIsSavingTemplate(true);
    try {
      const saved = await quickSaveUiTemplate(content);
      if (saved) clearUiTemplateLiveCache();
    } finally {
      setIsSavingTemplate(false);
    }
  }, [content]);

  const canSaveAsTemplate = useMemo(() => {
    if (!content.trim() || parseTemplateRef(content) !== null) {
      return false;
    }
    return parseGenerativeUISpec(content).ok;
  }, [content]);

  if (!content.trim()) {
    return (
      <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <AlertCircle className="h-8 w-8" />
        <p>No interactive UI content to display.</p>
      </div>
    );
  }

  return (
    <div className="custom-scrollbar bg-background h-full w-full overflow-y-auto p-6">
      {canSaveAsTemplate && (
        <div className="mb-3 flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSavingTemplate}
            className="h-7 gap-1.5 px-2.5 text-xs"
            onClick={() => void handleQuickSave()}
          >
            {isSavingTemplate ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <BookmarkPlus className="size-3.5" />
            )}
            Save as Template
          </Button>
        </div>
      )}
      <DynamicUIBlock
        rawSpec={content}
        hideSaveButton
        bindWorkflowGateStore={Boolean(
          artifactId && workflowGate?.activeArtifactId === artifactId,
        )}
        className="my-0"
      />
    </div>
  );
}
