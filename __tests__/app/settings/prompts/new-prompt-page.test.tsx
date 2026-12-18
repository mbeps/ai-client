import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPrompt } from "@/actions/prompts/create-prompt";
import NewPromptPage from "@/app/settings/prompts/new/page";
import type { PromptFormValues } from "@/components/prompt/prompt-form";
import { ROUTES } from "@/config/routes";

const { Push, LoadPrompts, Params, Hydrate, ShowSuccess, ShowError } =
  vi.hoisted(() => ({
    Push: vi.fn(),
    LoadPrompts: vi.fn(),
    Params: vi.fn(),
    Hydrate: vi.fn(),
    ShowSuccess: vi.fn(),
    ShowError: vi.fn(),
  }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: Push }),
  useSearchParams: Params,
  unstable_rethrow: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: ShowSuccess, error: ShowError },
}));
vi.mock("@/actions/prompts/create-prompt", () => ({ createPrompt: vi.fn() }));
vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: Hydrate,
}));
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (
    Select: (State: { loadPrompts: typeof LoadPrompts }) => unknown,
  ) => Select({ loadPrompts: LoadPrompts }),
}));
vi.mock("@/components/prompt/prompt-form", () => ({
  PromptForm: ({
    onSubmit,
    onCancel,
    defaultProjectId,
    defaultAssistantId,
    isSubmitting,
  }: {
    onSubmit: (Values: PromptFormValues) => Promise<void>;
    onCancel: () => void;
    defaultProjectId?: string;
    defaultAssistantId?: string;
    isSubmitting: boolean;
  }) => (
    <>
      <div>Project: {defaultProjectId ?? "None"}</div>
      <div>Agent: {defaultAssistantId ?? "None"}</div>
      <button
        type="button"
        disabled={isSubmitting}
        onClick={() =>
          onSubmit({
            title: " Review ",
            shortcut: " review ",
            content: " Review this draft. ",
            projectIds: defaultProjectId ? [defaultProjectId] : [],
            agentIds: defaultAssistantId ? [defaultAssistantId] : [],
          })
        }
      >
        Create Prompt
      </button>
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
    </>
  ),
}));

describe("New prompt page", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    Params.mockReturnValue(new URLSearchParams());
  });

  it.each([
    ["projectId=p1&agentId=a1&assistantId=legacy", "p1", "a1"],
    ["assistantId=legacy", "None", "legacy"],
    ["", "None", "None"],
  ])(
    "hydrates scopes and resolves default selections from %s",
    (Query, Project, Agent) => {
      Params.mockReturnValue(new URLSearchParams(Query));
      render(<NewPromptPage />);
      expect(Hydrate).toHaveBeenCalledWith(["projects", "agents", "prompts"]);
      expect(screen.getByText(`Project: ${Project}`)).toBeVisible();
      expect(screen.getByText(`Agent: ${Agent}`)).toBeVisible();
    },
  );

  it("normalizes the submission, reloads prompts, then returns to the list", async () => {
    Params.mockReturnValue(new URLSearchParams("projectId=p1&agentId=a1"));
    vi.mocked(createPrompt).mockResolvedValueOnce({
      ok: true,
      value: {
        id: "prompt-1",
        userId: "user-1",
        title: "Review",
        shortcut: "review",
        content: "Review this draft.",
        projectIds: ["p1"],
        agentIds: ["a1"],
        createdAt: new Date("2026-11-20T10:00:00Z"),
        updatedAt: new Date("2026-11-20T10:00:00Z"),
      },
    });
    LoadPrompts.mockImplementationOnce(async () =>
      expect(Push).not.toHaveBeenCalled(),
    );
    render(<NewPromptPage />);
    await userEvent.click(
      screen.getByRole("button", { name: "Create Prompt" }),
    );

    expect(createPrompt).toHaveBeenCalledWith({
      title: "Review",
      shortcut: "review",
      content: "Review this draft.",
      projectIds: ["p1"],
      agentIds: ["a1"],
    });
    expect(ShowSuccess).toHaveBeenCalledWith("Prompt created");
    expect(LoadPrompts).toHaveBeenCalledOnce();
    expect(Push).toHaveBeenCalledWith(ROUTES.SETTINGS.PROMPTS.path);
  });

  it("returns to the prompts list without saving on cancel", async () => {
    render(<NewPromptPage />);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(Push).toHaveBeenCalledWith(ROUTES.SETTINGS.PROMPTS.path);
    expect(createPrompt).not.toHaveBeenCalled();
  });

  it.each([
    ["Duplicate shortcut", "Duplicate shortcut"],
    ["", "Failed to create prompt"],
  ])(
    "reports a failed creation (%s) without navigating away",
    async (Message, Expected) => {
      vi.mocked(createPrompt).mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL", ref: "test-error", message: Message },
      });
      render(<NewPromptPage />);
      const Submit = screen.getByRole("button", { name: "Create Prompt" });
      await userEvent.click(Submit);
      expect(ShowError).toHaveBeenCalledWith(Expected);
      expect(LoadPrompts).not.toHaveBeenCalled();
      expect(Push).not.toHaveBeenCalled();
      expect(Submit).toBeEnabled();
    },
  );

  it.each([
    [new Error("Connection dropped"), "Connection dropped"],
    [null, "Failed to create prompt"],
  ])(
    "shows a transport error and allows retry (%s)",
    async (Failure, Expected) => {
      vi.mocked(createPrompt).mockRejectedValueOnce(Failure);
      render(<NewPromptPage />);
      const Submit = screen.getByRole("button", { name: "Create Prompt" });
      await userEvent.click(Submit);
      expect(ShowError).toHaveBeenCalledWith(Expected);
      expect(Submit).toBeEnabled();
      expect(Push).not.toHaveBeenCalled();
    },
  );
});
