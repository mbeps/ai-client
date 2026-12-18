import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NewSkillPage from "@/app/settings/skills/new/page";
import type { CreateSkillFormValues } from "@/components/skill/create-skill-form";
import { ROUTES } from "@/config/routes";

const mock = vi.hoisted(() => ({
  push: vi.fn(),
  create: vi.fn(),
  import: vi.fn(),
  reload: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  search: new URLSearchParams(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mock.push }),
  useSearchParams: () => mock.search,
  unstable_rethrow: vi.fn(),
}));
vi.mock("@/actions/skills/create-skill", () => ({ createSkill: mock.create }));
vi.mock("@/actions/skills/import-skill", () => ({
  importSkillFile: mock.import,
}));
vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: vi.fn(),
}));
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (
    select: (state: { loadSkills: typeof mock.reload }) => unknown,
  ) => select({ loadSkills: mock.reload }),
}));
vi.mock("sonner", () => ({
  toast: { error: mock.error, success: mock.success },
}));
vi.mock("@/components/skill/create-skill-form", () => ({
  CreateSkillForm: ({
    onSubmit,
    onCancel,
    defaultProjectId,
    defaultAssistantId,
  }: {
    onSubmit: (values: CreateSkillFormValues) => Promise<void>;
    onCancel: () => void;
    defaultProjectId?: string;
    defaultAssistantId?: string;
  }) => (
    <>
      <button
        type="button"
        onClick={() =>
          void onSubmit({
            name: "meeting-notes",
            displayName: "Meeting Notes",
            description: "Summarizes meetings",
            content: "Summarize the discussion.",
            enabled: true,
            projectIds: defaultProjectId ? [defaultProjectId] : [],
            agentIds: defaultAssistantId ? [defaultAssistantId] : [],
          })
        }
      >
        Save skill
      </button>
      <button type="button" onClick={onCancel}>
        Cancel creation
      </button>
    </>
  ),
}));
vi.mock("@/components/skill/skill-bundle-uploader", () => ({
  SkillBundleUploader: ({
    onUpload,
    onCancel,
  }: {
    onUpload: (file: File) => Promise<void>;
    onCancel: () => void;
  }) => (
    <>
      <button
        type="button"
        onClick={() => void onUpload(new File(["fixture"], "skill.zip"))}
      >
        Import file
      </button>
      <button type="button" onClick={onCancel}>
        Cancel upload
      </button>
    </>
  ),
}));

function openPage(search = "", tab = "create") {
  mock.search = new URLSearchParams(search);
  render(
    <NuqsTestingAdapter searchParams={`tab=${tab}`}>
      <NewSkillPage />
    </NuqsTestingAdapter>,
  );
  return userEvent.setup();
}

describe("new skill page", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mock.reload.mockResolvedValue(undefined);
  });

  it.each([
    ["", [], [], ROUTES.SETTINGS.SKILLS.path],
    ["projectId=p1&agentId=a1", ["p1"], ["a1"], ROUTES.PROJECTS.detail("p1")],
    ["agentId=a1&assistantId=legacy", [], ["a1"], ROUTES.AGENTS.detail("a1")],
    ["assistantId=legacy", [], ["legacy"], ROUTES.AGENTS.detail("legacy")],
  ])(
    "creates a scoped skill and returns to the originating page (%s)",
    async (query, projectIds, agentIds, destination) => {
      mock.create.mockResolvedValueOnce({ ok: true, value: { id: "skill" } });
      const user = openPage(query);
      await user.click(screen.getByRole("button", { name: "Save skill" }));
      await waitFor(() => expect(mock.push).toHaveBeenCalledWith(destination));
      expect(mock.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "meeting-notes",
          files: [],
          projectIds,
          agentIds,
        }),
      );
      expect(mock.reload).toHaveBeenCalledOnce();
      expect(mock.success).toHaveBeenCalledWith("Skill created");
    },
  );

  it.each([
    [{ ok: false, error: { message: "Duplicate skill" } }, "Duplicate skill"],
    [{ ok: false, error: { message: "" } }, "Failed to create skill"],
    [new Error("Unexpected error"), "Unexpected error"],
    ["Unexpected error", "Failed to create skill"],
  ])(
    "reports creation failures without navigating (%s)",
    async (failure, message) => {
      if (typeof failure !== "object" || failure instanceof Error)
        mock.create.mockRejectedValueOnce(failure);
      else mock.create.mockResolvedValueOnce(failure);
      const user = openPage();
      await user.click(screen.getByRole("button", { name: "Save skill" }));
      await waitFor(() => expect(mock.error).toHaveBeenCalledWith(message));
      expect(mock.push).not.toHaveBeenCalled();
    },
  );

  it.each(["Meeting Notes", ""])(
    "imports a bundle and refreshes the list (display name: %s)",
    async (displayName) => {
      mock.import.mockResolvedValueOnce({
        ok: true,
        value: { name: "meeting-notes", displayName },
      });
      const user = openPage("", "upload");
      await user.click(screen.getByRole("button", { name: "Import file" }));
      await waitFor(() =>
        expect(mock.push).toHaveBeenCalledWith(ROUTES.SETTINGS.SKILLS.path),
      );
      const file = mock.import.mock.calls[0][0].get("file");
      expect(file).toBeInstanceOf(File);
      expect(file.name).toBe("skill.zip");
      expect(mock.success).toHaveBeenCalledWith(
        `Skill "${displayName || "meeting-notes"}" imported successfully!`,
      );
    },
  );

  it.each([
    [{ ok: false, error: { message: "Invalid package" } }, "Invalid package"],
    [{ ok: false, error: { message: "" } }, "Failed to import skill"],
    [new Error("Upload unavailable"), "Upload unavailable"],
    ["Upload unavailable", "Failed to import skill"],
  ])(
    "reports import failures without refreshing (%s)",
    async (failure, message) => {
      if (typeof failure !== "object" || failure instanceof Error)
        mock.import.mockRejectedValueOnce(failure);
      else mock.import.mockResolvedValueOnce(failure);
      const user = openPage("", "upload");
      await user.click(screen.getByRole("button", { name: "Import file" }));
      await waitFor(() => expect(mock.error).toHaveBeenCalledWith(message));
      expect(mock.reload).not.toHaveBeenCalled();
      expect(mock.push).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["create", "Cancel creation"],
    ["upload", "Cancel upload"],
  ])("can cancel from the %s tab", async (tab, label) => {
    const user = openPage("", tab);
    await user.click(screen.getByRole("button", { name: label }));
    expect(mock.push).toHaveBeenCalledWith(ROUTES.SETTINGS.SKILLS.path);
  });
});
