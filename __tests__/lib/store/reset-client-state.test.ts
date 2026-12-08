import { describe, expect, it, vi } from "vitest";
import { handledInitialChatIds } from "@/lib/store/handled-initial-chats";
import { hydratedResources } from "@/lib/store/hydrated-resources";
import * as cacheModule from "@/lib/providers/invalidate-provider-registry-cache";
import { useAppStore } from "@/lib/store/use-app-store";
import { useWorkflowEditorStore } from "@/lib/store/use-workflow-editor-store";
import { resetClientState } from "@/lib/store/reset-client-state";

describe("resetClientState", () => {
  it("resets entity state, chat state, hydrated resources, provider cache, handled chats, and workflow editor store", () => {
    const resetEntitySpy = vi.fn();
    const resetChatSpy = vi.fn();
    const invalidateSpy = vi.spyOn(
      cacheModule,
      "invalidateProviderRegistryCache",
    );

    vi.spyOn(useAppStore, "getState").mockReturnValue({
      resetEntityState: resetEntitySpy,
      resetChatState: resetChatSpy,
    } as unknown as ReturnType<typeof useAppStore.getState>);

    hydratedResources.add("projects");
    hydratedResources.add("skills");
    handledInitialChatIds.add("chat-1");
    useWorkflowEditorStore.getState().setEditorInstance({} as never);
    useWorkflowEditorStore.getState().setSelectedNodeId("node-1");

    expect(hydratedResources.size).toBe(2);
    expect(handledInitialChatIds.size).toBe(1);
    expect(useWorkflowEditorStore.getState().selectedNodeId).toBe("node-1");

    resetClientState();

    expect(resetEntitySpy).toHaveBeenCalledTimes(1);
    expect(resetChatSpy).toHaveBeenCalledTimes(1);
    expect(hydratedResources.size).toBe(0);
    expect(handledInitialChatIds.size).toBe(0);
    expect(useWorkflowEditorStore.getState().editorInstance).toBeNull();
    expect(useWorkflowEditorStore.getState().selectedNodeId).toBeNull();
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
  });
});
