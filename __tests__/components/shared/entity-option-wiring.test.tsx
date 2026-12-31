import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAgent } from "@/actions/agents/delete-agent";
import { renameAgent } from "@/actions/agents/rename-agent";
import { deleteKnowledgebase } from "@/actions/knowledgebases/delete-knowledgebase";
import { updateKnowledgebase } from "@/actions/knowledgebases/update-knowledgebase";
import { deleteWorkflow } from "@/actions/workflows/delete-workflow";
import { renameWorkflow } from "@/actions/workflows/rename-workflow";
import { AgentOptions } from "@/components/agent/agent-options";
import { KnowledgebaseOptions } from "@/components/knowledgebase/knowledgebase-options";
import { WorkflowOptions } from "@/components/workflows/editor/workflow-options";
import { ROUTES } from "@/config/routes";
import type { Agent } from "@/types/agent/agent";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { WorkflowItem } from "@/types/workflows/workflow";

const refresh = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const createNewChat = vi.hoisted(() => vi.fn());
const loadAgents = vi.hoisted(() => vi.fn());
const removeAgent = vi.hoisted(() => vi.fn());
const loadKnowledgebases = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, replace }),
  unstable_rethrow: vi.fn(),
}));
vi.mock("@/hooks/chat/use-create-chat", () => ({
  useCreateChat: () => createNewChat,
}));
vi.mock("@/actions/agents/delete-agent", () => ({ deleteAgent: vi.fn() }));
vi.mock("@/actions/agents/rename-agent", () => ({ renameAgent: vi.fn() }));
vi.mock("@/actions/knowledgebases/delete-knowledgebase", () => ({
  deleteKnowledgebase: vi.fn(),
}));
vi.mock("@/actions/knowledgebases/update-knowledgebase", () => ({
  updateKnowledgebase: vi.fn(),
}));
vi.mock("@/actions/workflows/delete-workflow", () => ({
  deleteWorkflow: vi.fn(),
}));
vi.mock("@/actions/workflows/rename-workflow", () => ({
  renameWorkflow: vi.fn(),
}));
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: Object.assign((
    select: (state: {
      loadAgents: typeof loadAgents;
      deleteAgent: typeof removeAgent;
    }) => unknown,
  ) => select({ loadAgents, deleteAgent: removeAgent }), { getState: () => ({ loadKnowledgebases }) }),
}));

describe("Entity option commands", () => {
  const onAfterMutation = vi.fn();
  const entity = { id: "entity", name: "Original" };

  beforeEach(() => vi.resetAllMocks());

  it.each([
    [
      <AgentOptions agent={entity as Agent} />,
      "Rename Agent",
      "Delete Agent",
      renameAgent,
      deleteAgent,
      "Updated",
      "/agents",
    ],
    [
      <KnowledgebaseOptions
        kb={entity as Knowledgebase}
        onAfterMutation={onAfterMutation}
      />,
      "Rename",
      "Delete",
      updateKnowledgebase,
      deleteKnowledgebase,
      { name: "Updated" },
      "/knowledgebases",
    ],
    [
      <WorkflowOptions workflow={entity as WorkflowItem} />,
      "Rename Workflow",
      "Delete Workflow",
      renameWorkflow,
      deleteWorkflow,
      { name: "Updated" },
      ROUTES.WORKFLOWS.AUTOMATIONS.path,
    ],
  ] as const)(
    "uses the matching rename and delete actions for %s",
    async (element, rename, remove, renameAction, removeAction, input, redirect) => {
      vi.mocked(renameAction).mockResolvedValueOnce({
        ok: true,
        value: {},
      } as Awaited<ReturnType<typeof renameAction>>);
      vi.mocked(removeAction).mockResolvedValueOnce({
        ok: true,
        value: undefined,
      } as Awaited<ReturnType<typeof removeAction>>);
      const user = userEvent.setup();
      render(element);
      await user.click(screen.getByRole("button"));
      await user.click(await screen.findByRole("menuitem", { name: rename }));
      const dialog = screen.getByRole("dialog");
      fireEvent.change(within(dialog).getByRole("textbox"), {
        target: { value: "Updated" },
      });
      await user.click(
        within(dialog).getByRole("button", { name: "Save", exact: true }),
      );
      expect(renameAction).toHaveBeenCalledExactlyOnceWith("entity", input);

      await user.click(screen.getByRole("button"));
      await user.click(await screen.findByRole("menuitem", { name: remove }));
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", {
          name: "Delete",
          exact: true,
        }),
      );
      expect(removeAction).toHaveBeenCalledExactlyOnceWith("entity");
      expect(replace).toHaveBeenCalledWith(redirect);
      if (rename === "Rename Agent")
        expect(removeAgent).toHaveBeenCalledWith("entity");
      if (rename === "Rename") expect(onAfterMutation).toHaveBeenCalled();
    },
  );

  it("opens a new chat with the agent's ID and preserves the agent when deletion fails", async () => {
    vi.mocked(deleteAgent).mockResolvedValueOnce({
      ok: false,
      error: { code: "NOT_FOUND", message: "Missing agent" },
    });
    const user = userEvent.setup();
    render(<AgentOptions agent={entity as Agent} />);
    await user.click(screen.getByRole("button"));
    await user.click(await screen.findByRole("menuitem", { name: "New Chat" }));
    expect(createNewChat).toHaveBeenCalledExactlyOnceWith(
      "New Chat",
      undefined,
      "entity",
    );
    await user.click(screen.getByRole("button"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Delete Agent" }),
    );
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Delete",
        exact: true,
      }),
    );
    expect(deleteAgent).toHaveBeenCalledWith("entity");
    expect(removeAgent).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});
