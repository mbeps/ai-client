import { describe, expect, it, vi } from "vitest";
import {
  getHydrationEpoch,
  hydratedResources,
  inFlightHydrations,
} from "@/lib/store/hydrated-resources";
import * as cacheModule from "@/lib/providers/invalidate-provider-registry-cache";
import { useAppStore } from "@/lib/store/use-app-store";
import { useWorkflowEditorStore } from "@/lib/store/use-workflow-editor-store";
import { resetClientState } from "@/lib/store/reset-client-state";

describe("resetClientState", () => {
  it("resets entity state, chat state, hydrated resources, provider cache, and workflow editor store", () => {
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

    const initialEpoch = getHydrationEpoch();
    hydratedResources.add("projects");
    hydratedResources.add("skills");
    inFlightHydrations.set("projects", Promise.resolve(true));
    useWorkflowEditorStore.getState().setEditorInstance({} as never);
    useWorkflowEditorStore.getState().setSelectedNodeId("node-1");
    useWorkflowEditorStore
      .getState()
      .setBuilderModelId("chat-wf-1", "qa-builder-mock");
    const modelMapBefore = useWorkflowEditorStore.getState().builderModelByChatId;
    useWorkflowEditorStore
      .getState()
      .setBuilderModelId("chat-wf-1", "qa-builder-mock");
    expect(useWorkflowEditorStore.getState().builderModelByChatId).toBe(
      modelMapBefore,
    );

    expect(hydratedResources.size).toBe(2);
    expect(inFlightHydrations.size).toBe(1);
    expect(useWorkflowEditorStore.getState().selectedNodeId).toBe("node-1");
    expect(useWorkflowEditorStore.getState().builderModelByChatId).toEqual({
      "chat-wf-1": "qa-builder-mock",
    });

    resetClientState();

    expect(resetEntitySpy).toHaveBeenCalledTimes(1);
    expect(resetChatSpy).toHaveBeenCalledTimes(1);
    expect(hydratedResources.size).toBe(0);
    expect(inFlightHydrations.size).toBe(0);
    expect(getHydrationEpoch()).toBe(initialEpoch + 1);
    expect(useWorkflowEditorStore.getState().editorInstance).toBeNull();
    expect(useWorkflowEditorStore.getState().selectedNodeId).toBeNull();
    expect(useWorkflowEditorStore.getState().builderModelByChatId).toEqual({});
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
  });
});
