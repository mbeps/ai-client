import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InteractiveUiCatalog } from "@/components/settings/interactive-ui-catalog";
import { RecentUiSpecsTab } from "@/components/settings/recent-ui-specs-tab";
import { SavedUiTemplatesTab } from "@/components/settings/saved-ui-templates-tab";
import { UiTemplateDetailView } from "@/components/settings/ui-template-detail-view";
import { ROUTES } from "@/config/routes";
import { MAX_UI_TEMPLATE_CATALOG_ITEMS } from "@/config/ui-templates";
import type { UiTemplateItem } from "@/types/ui-template/ui-template";

const api = vi.hoisted(() => ({
  listRecentUiSpecs: vi.fn(),
  listUiTemplates: vi.fn(),
  updateUiTemplate: vi.fn(),
  deleteUiTemplate: vi.fn(),
  quickSave: vi.fn(),
  clearCache: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: api.refresh, push: api.push }),
}));
vi.mock("sonner", () => ({ toast: { error: api.error, success: api.success } }));
vi.mock("@/actions/ui-templates/ui-template-actions", () => ({
  listRecentUiSpecs: api.listRecentUiSpecs,
  listUiTemplates: api.listUiTemplates,
  updateUiTemplate: api.updateUiTemplate,
  deleteUiTemplate: api.deleteUiTemplate,
}));
vi.mock("@/lib/generative-ui/quick-save-ui-template", () => ({
  quickSaveUiTemplate: api.quickSave,
}));
vi.mock("@/components/chat/generative-ui/dynamic-ui-block", () => ({
  DynamicUIBlock: ({ rawSpec }: { rawSpec: string }) => <output>{rawSpec}</output>,
  clearUiTemplateLiveCache: api.clearCache,
}));

const template: UiTemplateItem = {
  id: "template-1",
  name: "invoice",
  description: "Draft an invoice",
  spec: "invoice preview",
  defaultState: { recipient: "example@example.test", amount: 20 },
  enabled: true,
  lastUsedAt: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};
const failed = { ok: false, error: { code: "NOT_FOUND", message: "No longer available" } };

function clickButton(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

async function confirmDelete(buttonName: string) {
  clickButton(buttonName);
  const dialog = screen.getByRole("alertdialog", { name: "Delete UI template?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
}

beforeEach(() => {
  vi.resetAllMocks();
  api.listRecentUiSpecs.mockResolvedValue({ ok: true, value: [] });
  api.listUiTemplates.mockResolvedValue({ ok: true, value: [] });
});

describe("Interactive UI catalog", () => {
  it("expands previews independently and as a group", async () => {
    const component = { name: "Text", description: "A label", slots: [], props: [], sampleSpec: "text preview" };
    const other = { ...component, name: "Row", sampleSpec: "row preview" };
    render(
      <InteractiveUiCatalog
        groups={[["Layout", [component]], ["Display & Data", [other, { ...other, name: "Column", sampleSpec: "column preview" }]]]}
        actions={[{ name: "open", description: "Opens an item", params: [
          { name: "id", type: "string", required: true },
          { name: "label", type: "string", required: false },
        ] }]}
      />,
      { wrapper: NuqsTestingAdapter },
    );
    expect(screen.getByText("1 component")).toBeInTheDocument();
    expect(screen.getByText("2 components")).toBeInTheDocument();
    expect(screen.getByText("1 action")).toBeInTheDocument();
    expect(screen.getByText("label?:")).toBeInTheDocument();

    const layout = screen.getByRole("heading", { name: "Layout" }).closest("section")!;
    fireEvent.click(within(layout).getByRole("button", { name: "Preview" }));
    expect(screen.getByText("text preview")).toBeInTheDocument();
    expect(screen.queryByText("row preview")).not.toBeInTheDocument();
    fireEvent.click(within(layout).getByRole("button", { name: "Hide preview" }));
    expect(screen.queryByText("text preview")).not.toBeInTheDocument();

    clickButton("Show all previews");
    expect(screen.getAllByRole("status")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Hide all previews" })).toHaveAttribute("aria-pressed", "true");
    clickButton("Hide all previews");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Saved Templates" }), { button: 0, ctrlKey: false });
    expect(await screen.findByText("No saved UI templates yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show all previews" })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Recent" }), { button: 0, ctrlKey: false });
    expect(await screen.findByText("No recent UI specs found")).toBeInTheDocument();
  });

  it("does not mark an empty catalog as expanded", () => {
    render(<InteractiveUiCatalog groups={[]} actions={[]} />, { wrapper: NuqsTestingAdapter });
    expect(screen.getByText("0 actions")).toBeInTheDocument();
    clickButton("Show all previews");
    expect(screen.getByRole("button", { name: "Show all previews" })).toHaveAttribute("aria-pressed", "false");
  });
});

describe("Recent UI specs", () => {
  it("reports a failed scan and clears the loading state", async () => {
    api.listRecentUiSpecs.mockResolvedValue(failed);
    render(<RecentUiSpecsTab />);
    expect(screen.getByText("Scanning recent chats...")).toBeInTheDocument();
    expect(await screen.findByText("No recent UI specs found")).toBeInTheDocument();
    expect(api.error).toHaveBeenCalledWith("No longer available");
  });

  it("allows previewing and retrying a save, then locks the saved item", async () => {
    const pending = Promise.withResolvers<boolean>();
    api.listRecentUiSpecs.mockResolvedValue({
      ok: true,
      value: [{ hash: "recent-hash", previewSpec: "recent preview", chatId: "chat-1", createdAt: template.createdAt }],
    });
    api.quickSave.mockResolvedValueOnce(false).mockReturnValueOnce(pending.promise);
    render(<RecentUiSpecsTab />);
    expect(await screen.findByRole("link", { name: "Open chat" })).toHaveAttribute("href", ROUTES.CHATS.detail("chat-1"));
    clickButton("Preview");
    expect(screen.getByText("recent preview")).toBeInTheDocument();
    clickButton("Hide");
    expect(screen.queryByText("recent preview")).not.toBeInTheDocument();
    clickButton("Save as Template");
    await waitFor(() => expect(screen.getByRole("button", { name: "Save as Template" })).toBeEnabled());
    expect(api.clearCache).not.toHaveBeenCalled();
    clickButton("Save as Template");
    expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
    await act(async () => pending.resolve(true));
    expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
    expect(api.quickSave).toHaveBeenLastCalledWith("recent preview");
    expect(api.clearCache).toHaveBeenCalledOnce();
  });
});

describe("Saved UI templates", () => {
  it("reports listing errors and leaves the empty state usable", async () => {
    api.listUiTemplates.mockResolvedValue(failed);
    render(<SavedUiTemplatesTab />);
    expect(screen.getByText("Loading saved templates...")).toBeInTheDocument();
    expect(await screen.findByText("No saved UI templates yet")).toBeInTheDocument();
    expect(api.error).toHaveBeenCalledWith("No longer available");
  });

  it("rolls back a failed toggle and only removes a template after successful deletion", async () => {
    const other = { ...template, id: "other", name: "receipt" };
    api.listUiTemplates.mockResolvedValue({ ok: true, value: [template, other] });
    api.updateUiTemplate.mockResolvedValueOnce(failed).mockResolvedValueOnce({
      ok: true, value: { ...template, enabled: false },
    });
    api.deleteUiTemplate.mockResolvedValueOnce(failed).mockResolvedValueOnce({ ok: true });
    render(<SavedUiTemplatesTab />);
    const toggle = await screen.findByRole("switch", { name: "Toggle invoice" });
    const card = toggle.closest('[data-slot="card"]') as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Preview" }));
    expect(screen.getByText("invoice preview")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Hide" }));
    expect(screen.queryByText("invoice preview")).not.toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Edit invoice" })).toHaveAttribute("href", ROUTES.SETTINGS.INTERACTIVE_UI.detail(template.id));

    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    await waitFor(() => expect(toggle).toBeChecked());
    expect(api.error).toHaveBeenCalledWith("No longer available");
    expect(api.clearCache).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    await waitFor(() => expect(api.clearCache).toHaveBeenCalledOnce());
    expect(toggle).not.toBeChecked();
    expect(api.updateUiTemplate).toHaveBeenLastCalledWith(template.id, { enabled: false });
    expect(screen.getByRole("switch", { name: "Toggle receipt" })).toBeChecked();

    await confirmDelete("Delete invoice");
    expect(screen.getByText("invoice", { exact: true })).toBeInTheDocument();
    await confirmDelete("Delete invoice");
    expect(api.deleteUiTemplate).toHaveBeenLastCalledWith(template.id);
    expect(screen.queryByText("invoice", { exact: true })).not.toBeInTheDocument();
    expect(api.success).toHaveBeenCalledWith('Deleted template "invoice"');
  });

  it("warns only after the enabled-template limit is exceeded", async () => {
    const extra = { ...template, id: "extra", name: "extra", enabled: false };
    api.listUiTemplates.mockResolvedValue({
      ok: true,
      value: [
        ...Array.from({ length: MAX_UI_TEMPLATE_CATALOG_ITEMS }, (_, i) => ({
          ...template, id: `t-${i}`, name: `template-${i}`,
        })),
        extra,
      ],
    });
    api.updateUiTemplate.mockResolvedValue({ ok: true, value: { ...extra, enabled: true } });
    render(<SavedUiTemplatesTab />);
    const toggle = await screen.findByRole("switch", { name: "Toggle extra" });
    expect(screen.queryByText("Catalog prompt limit exceeded")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(await screen.findByText("Catalog prompt limit exceeded")).toBeInTheDocument();
    await waitFor(() => expect(api.clearCache).toHaveBeenCalledOnce());
  });
});

describe("UI template detail", () => {
  it("validates required fields, saves scrubbed defaults and applies server values", async () => {
    const pending = Promise.withResolvers<{ ok: true; value: UiTemplateItem }>();
    api.updateUiTemplate.mockResolvedValueOnce(failed).mockReturnValueOnce(pending.promise);
    render(<UiTemplateDetailView template={template} />);
    const name = screen.getByRole("textbox", { name: "Name (slug)" });
    const description = screen.getByRole("textbox", { name: "Description" });
    const form = name.closest("form")!;
    fireEvent.change(name, { target: { value: "---" } });
    expect(screen.getByRole("heading", { name: "invoice" })).toBeInTheDocument();
    fireEvent.submit(form);
    expect(api.updateUiTemplate).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: "New  INVOICE " } });
    fireEvent.change(description, { target: { value: "   " } });
    fireEvent.submit(form);
    expect(api.error).toHaveBeenLastCalledWith("Template name and description are required.");
    expect(api.updateUiTemplate).not.toHaveBeenCalled();

    fireEvent.change(description, { target: { value: " Edited description " } });
    fireEvent.click(screen.getByRole("switch", { name: "Enabled" }));
    fireEvent.click(screen.getByRole("switch", { name: "Clear default state values" }));
    clickButton("Save Changes");
    await waitFor(() => expect(api.error).toHaveBeenLastCalledWith("No longer available"));
    expect(api.refresh).not.toHaveBeenCalled();
    clickButton("Save Changes");
    expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
    expect(api.updateUiTemplate).toHaveBeenLastCalledWith(template.id, {
      name: "new-invoice", description: "Edited description", enabled: false,
      defaultState: { recipient: "", amount: 0 },
    });
    await act(async () => pending.resolve({
      ok: true,
      value: { ...template, name: "new-invoice", description: "Server description", enabled: false },
    }));
    expect(description).toHaveValue("Server description");
    expect(screen.getByRole("switch", { name: "Clear default state values" })).not.toBeChecked();
    expect(api.clearCache).toHaveBeenCalledOnce();
    expect(api.refresh).toHaveBeenCalledOnce();
  });

  it("stays on the detail page after a rejected delete and navigates after success", async () => {
    api.deleteUiTemplate.mockResolvedValueOnce(failed).mockResolvedValueOnce({ ok: true });
    render(<UiTemplateDetailView template={template} />);
    await confirmDelete("Delete Template");
    expect(api.error).toHaveBeenCalledWith("No longer available");
    expect(api.push).not.toHaveBeenCalled();
    await confirmDelete("Delete Template");
    expect(api.push).toHaveBeenCalledWith(`${ROUTES.SETTINGS.INTERACTIVE_UI.path}?tab=saved`);
    expect(api.refresh).toHaveBeenCalledOnce();
  });
});
