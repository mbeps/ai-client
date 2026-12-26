"use client";

import {
  ActionProvider,
  Renderer,
  type Spec,
  StateProvider,
  useStateStore,
  VisibilityProvider,
} from "@json-render/react";
import { AlertCircle, BookmarkPlus, Loader2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getUiTemplateByName } from "@/actions/ui-templates/ui-template-actions";
import { DynamicUIErrorBoundary } from "@/components/chat/generative-ui/dynamic-ui-error-boundary";
import { DynamicUISkeleton } from "@/components/chat/generative-ui/dynamic-ui-skeleton";
import {
  useGenerativeUIActions,
  WorkflowGateTargetProvider,
} from "@/components/chat/generative-ui/generative-ui-context";
import { generativeUIRegistry } from "@/components/chat/generative-ui/registry";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { parseGenerativeUISpec } from "@/lib/generative-ui/parse-spec";
import { quickSaveUiTemplate } from "@/lib/generative-ui/quick-save-ui-template";
import {
  expandTemplateSpec,
  hashUiSpecFence,
  parseTemplateRef,
} from "@/lib/generative-ui/template-utils";
import { getHydrationEpoch } from "@/lib/store/hydrated-resources";
import { cn } from "@/lib/utils";
import type { DynamicUIBlockProps } from "@/types/components/chat/generative-ui/dynamic-ui-block";
import type { ParseSpecResult } from "@/types/lib/generative-ui/parse-spec";
import type { UiTemplateItem } from "@/types/ui-template/ui-template";

// ponytail: lazily cleared on hydration epoch mismatch instead of being imported by
// `resetClientState()`, keeping `@json-render/react` out of the authenticated layout bundle.
let liveTemplateCacheEpoch = getHydrationEpoch();
const liveTemplateCache = new Map<string, Promise<UiTemplateItem | null>>();

/**
 * Clears the cached UI template map when the store invalidation epoch advances.
 */
function syncTemplateCacheEpoch(): number {
  const epoch = getHydrationEpoch();
  if (epoch !== liveTemplateCacheEpoch) {
    liveTemplateCache.clear();
    liveTemplateCacheEpoch = epoch;
  }
  return epoch;
}

/**
 * Clears the client-side live template fallback cache after template edits or deletes.
 */
export function clearUiTemplateLiveCache(): void {
  liveTemplateCache.clear();
}

/**
 * Fetches a UI template by slug using an in-memory promise cache to deduplicate requests.
 */
function fetchTemplateCached(slug: string): Promise<UiTemplateItem | null> {
  const epoch = syncTemplateCacheEpoch();
  const existing = liveTemplateCache.get(slug);
  if (existing) {
    return existing;
  }
  const request = getUiTemplateByName(slug)
    .then((result) => {
      if (getHydrationEpoch() !== epoch) {
        return null;
      }
      if (!result.ok) {
        liveTemplateCache.delete(slug);
        return null;
      }
      return result.value;
    })
    .catch(() => {
      if (getHydrationEpoch() === epoch) {
        liveTemplateCache.delete(slug);
      }
      return null;
    });
  liveTemplateCache.set(slug, request);
  return request;
}

/**
 * Fallback placeholder rendered when a dynamic UI spec is loading or invalid.
 */
function SpecFallback({
  message,
  rawSpec,
  className,
}: {
  message: string;
  rawSpec: string;
  className?: string;
}) {
  return (
    <div className={cn("not-typeset my-3 space-y-2", className)}>
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertTitle>Unable to render interactive UI</AlertTitle>
        <AlertDescription>{message}</AlertDescription>
      </Alert>
      <div className="border-border bg-muted/60 dark:bg-muted/30 overflow-x-auto rounded-lg border p-3 font-mono text-xs">
        <pre className="m-0 bg-transparent p-0 leading-relaxed whitespace-pre-wrap">
          <code>{rawSpec}</code>
        </pre>
      </div>
    </div>
  );
}

/**
 * Bridges JSON-render action callbacks inside a dynamic UI block to the host handler.
 */
function DynamicUIActionBridge({
  spec,
  onSendChatMessage,
  isWorkflowGateTarget,
}: {
  spec: Spec;
  onSendChatMessage: (params: Record<string, unknown>) => Promise<void>;
  isWorkflowGateTarget: boolean;
}) {
  const { workflowGate } = useGenerativeUIActions();
  const { getSnapshot } = useStateStore();
  // `@json-render/react` captures `ActionProvider.handlers` in `useState` on mount only;
  // refs ensure handlers always read the latest gate state and callbacks.
  const workflowGateRef = useRef(workflowGate);
  const isWorkflowGateTargetRef = useRef(isWorkflowGateTarget);
  const sendChatMessageRef = useRef(onSendChatMessage);
  useLayoutEffect(() => {
    workflowGateRef.current = workflowGate;
    isWorkflowGateTargetRef.current = isWorkflowGateTarget;
    sendChatMessageRef.current = onSendChatMessage;
  });

  const handlers = useMemo(
    () => ({
      sendChatMessage: (params: Record<string, unknown>) =>
        sendChatMessageRef.current(params),
      submitWorkflowInput: async (params: Record<string, unknown>) => {
        const gate = workflowGateRef.current;
        if (
          !isWorkflowGateTargetRef.current ||
          !gate?.active ||
          gate.isSubmitting
        ) {
          return;
        }
        const decision = params.decision === "reject" ? "reject" : "approve";
        await gate.onSubmit(decision, getSnapshot());
      },
    }),
    [getSnapshot],
  );

  return (
    <WorkflowGateTargetProvider isTarget={isWorkflowGateTarget}>
      <VisibilityProvider>
        <ActionProvider handlers={handlers}>
          <Renderer spec={spec} registry={generativeUIRegistry} />
        </ActionProvider>
      </VisibilityProvider>
    </WorkflowGateTargetProvider>
  );
}

/**
 * Renders a declarative `@json-render/react` UI spec in-DOM using local Shadcn
 * primitives, with streaming skeleton, snapshot-first `$use` template resolution,
 * live fallback, validation fallback, error isolation, and Save as Template trigger.
 */
export function DynamicUIBlock({
  rawSpec,
  isStreaming = false,
  isUnclosed = false,
  uiSnapshots,
  hideSaveButton = false,
  bindWorkflowGateStore = false,
  className,
}: DynamicUIBlockProps) {
  const {
    sendMessage,
    isStreaming: isChatStreaming,
    workflowGate,
  } = useGenerativeUIActions();
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  const handleQuickSave = useCallback(async () => {
    setIsSavingTemplate(true);
    try {
      const saved = await quickSaveUiTemplate(rawSpec);
      if (saved) clearUiTemplateLiveCache();
    } finally {
      setIsSavingTemplate(false);
    }
  }, [rawSpec]);

  const templateRef = useMemo(
    () => (isStreaming && isUnclosed ? null : parseTemplateRef(rawSpec)),
    [isStreaming, isUnclosed, rawSpec],
  );

  const snapshotJson = useMemo(() => {
    if (!templateRef || !uiSnapshots) return undefined;
    const hash = hashUiSpecFence(rawSpec);
    return Object.hasOwn(uiSnapshots, hash) ? uiSnapshots[hash] : undefined;
  }, [rawSpec, templateRef, uiSnapshots]);

  const [liveResolved, setLiveResolved] = useState<{
    key: string;
    result: ParseSpecResult;
  } | null>(null);

  const lookupKey = useMemo(() => {
    if (!templateRef || snapshotJson !== undefined || isStreaming) {
      return null;
    }
    return `${templateRef.slug}:${hashUiSpecFence(rawSpec)}`;
  }, [isStreaming, rawSpec, snapshotJson, templateRef]);

  useEffect(() => {
    if (!lookupKey || !templateRef) return;
    let isCancelled = false;

    fetchTemplateCached(templateRef.slug).then((tpl) => {
      if (isCancelled) return;
      if (!tpl) {
        setLiveResolved({
          key: lookupKey,
          result: {
            ok: false,
            error: `Template "${templateRef.slug}" is unavailable`,
          },
        });
        return;
      }
      const expanded = expandTemplateSpec(
        tpl.spec,
        tpl.defaultState ?? {},
        templateRef.state,
      );
      setLiveResolved({ key: lookupKey, result: expanded });
    });

    return () => {
      isCancelled = true;
    };
  }, [lookupKey, templateRef]);

  const parsed = useMemo((): ParseSpecResult | "loading" => {
    if (isStreaming && isUnclosed) {
      return { ok: false, error: "Streaming" };
    }
    if (!templateRef) {
      return parseGenerativeUISpec(rawSpec);
    }
    if (snapshotJson !== undefined) {
      return parseGenerativeUISpec(snapshotJson);
    }
    if (isStreaming) {
      return "loading";
    }
    if (liveResolved && liveResolved.key === lookupKey) {
      return liveResolved.result;
    }
    return "loading";
  }, [
    isStreaming,
    isUnclosed,
    liveResolved,
    lookupKey,
    rawSpec,
    snapshotJson,
    templateRef,
  ]);

  const handleSendChatMessage = useCallback(
    async (params: Record<string, unknown>) => {
      const message =
        typeof params.message === "string" ? params.message.trim() : "";
      if (!isChatStreaming && sendMessage && message) {
        await sendMessage(message);
      }
    },
    [isChatStreaming, sendMessage],
  );

  if ((isStreaming && isUnclosed) || parsed === "loading") {
    return <DynamicUISkeleton className={className} />;
  }

  if (!parsed.ok) {
    const fallbackContent = templateRef?.state
      ? JSON.stringify(templateRef.state, null, 2)
      : rawSpec;
    return (
      <SpecFallback
        message={parsed.error}
        rawSpec={fallbackContent}
        className={className}
      />
    );
  }

  const canSaveAsTemplate = !isStreaming && !hideSaveButton && !templateRef;
  const boundStore = bindWorkflowGateStore
    ? workflowGate?.stateStore
    : undefined;

  return (
    <div className={cn("group not-typeset relative my-3 w-full", className)}>
      <DynamicUIErrorBoundary
        key={rawSpec}
        fallback={(err) => (
          <SpecFallback
            message={err.message || "Unexpected render error"}
            rawSpec={rawSpec}
          />
        )}
      >
        <StateProvider
          key={boundStore ? "gate-controlled" : "local"}
          store={boundStore}
          initialState={parsed.spec.state ?? {}}
        >
          <DynamicUIActionBridge
            spec={parsed.spec}
            onSendChatMessage={handleSendChatMessage}
            isWorkflowGateTarget={bindWorkflowGateStore}
          />
        </StateProvider>
      </DynamicUIErrorBoundary>

      {canSaveAsTemplate && (
        <div className="mt-1.5 flex justify-end opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isSavingTemplate}
            className="text-muted-foreground hover:text-foreground h-7 gap-1.5 px-2 text-xs"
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
    </div>
  );
}
