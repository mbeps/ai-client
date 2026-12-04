"use client";

import { clearHandledInitialChatIds } from "@/components/chat/chat-page-client";
import { useWorkflowEditorStore } from "@/components/workflows/canvas/workflow-editor-store";
import { clearAllInflightState } from "@/hooks/chat/stream/use-stream-inflight-state";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import { hydratedResources } from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";
import { useChatToolsStore } from "@/lib/store/use-chat-tools-store";

/**
 * Resets all in-memory client state across stores and caches upon user sign-out
 * or account transition. Clears Zustand entity and chat slices, clears hydrated
 * resource tracking set, invalidates cached provider/model registries silently,
 * clears persisted chat tool selections, in-flight timers/sessionStorage,
 * handled initial chat IDs, and workflow editor state.
 *
 * @author Maruf Bepary
 */
export function resetClientState(): void {
  useAppStore.getState().resetEntityState();
  useAppStore.getState().resetChatState();
  hydratedResources.clear();
  invalidateProviderRegistryCache(undefined, { silent: true });
  useChatToolsStore.getState().clearAll();
  useChatToolsStore.persist?.clearStorage?.();
  clearAllInflightState();
  clearHandledInitialChatIds();
  useWorkflowEditorStore.getState().reset();
}
