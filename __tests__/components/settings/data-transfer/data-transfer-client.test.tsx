import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listChats } from "@/actions/chats/list-chats";
import { exportData } from "@/actions/data-transfer/export-data";
import { importData } from "@/actions/data-transfer/import-data";
import { DataTransferClient } from "@/components/settings/data-transfer/data-transfer-client";
import { DATA_TRANSFER_FORMAT, DATA_TRANSFER_SECTIONS, MAX_IMPORT_FILE_BYTES } from "@/schemas/data-transfer/data-transfer";
import type { DataTransferSection } from "@/types/schemas/data-transfer/data-transfer";

let currentTab = "export";
const mockSetTab = vi.fn((next: string) => {
  currentTab = next;
});
const mockRefresh = vi.fn();
const mockLoadProjects = vi.fn().mockResolvedValue(true);
const mockLoadChats = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: mockRefresh }),
}));

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: () => ({
      withOptions: () => ({}),
    }),
  },
  useQueryState: () => [currentTab, mockSetTab],
}));

vi.mock("@/actions/data-transfer/export-data", () => ({
  exportData: vi.fn(),
}));

vi.mock("@/actions/data-transfer/import-data", () => ({
  importData: vi.fn(),
}));

vi.mock("@/actions/chats/list-chats", () => ({
  listChats: vi.fn(),
}));

vi.mock("@/lib/providers/invalidate-provider-registry-cache", () => ({
  invalidateProviderRegistryCache: vi.fn(),
}));

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      loadUserSettings: vi.fn().mockResolvedValue(true),
      loadProjects: mockLoadProjects,
      loadAgents: vi.fn().mockResolvedValue(true),
      loadPrompts: vi.fn().mockResolvedValue(true),
      loadSkills: vi.fn().mockResolvedValue(true),
      loadMemories: vi.fn().mockResolvedValue(true),
      loadMcpServers: vi.fn().mockResolvedValue(true),
      loadWorkflows: vi.fn().mockResolvedValue(true),
      loadChats: mockLoadChats,
    }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const INITIAL_COUNTS = Object.fromEntries(
  DATA_TRANSFER_SECTIONS.map((s, idx) => [s, idx + 1]),
) as Record<DataTransferSection, number>;

describe("DataTransferClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentTab = "export";
    globalThis.URL.createObjectURL = vi.fn(() => "blob:url");
    globalThis.URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  it("renders export counts, toggles Clear / Select All, and exports selected sections", async () => {
    const user = userEvent.setup();
    vi.mocked(exportData).mockResolvedValueOnce({
      ok: true,
      value: {
        format: DATA_TRANSFER_FORMAT,
        version: "1",
        exportedAt: new Date().toISOString(),
      },
    } as never);

    render(<DataTransferClient initialCounts={INITIAL_COUNTS} />);

    expect(screen.getByText("Export Workspace Data")).toBeInTheDocument();
    const exportBtn = screen.getByRole("button", {
      name: /Export Selected \(JSON\)/i,
    });
    expect(exportBtn).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(exportBtn).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Select All" }));
    expect(exportBtn).toBeEnabled();

    await user.click(exportBtn);
    await waitFor(() => expect(exportData).toHaveBeenCalledTimes(1));
  });

  it("validates oversized/invalid/schema-error files, previews, clears stale preview, and refreshes chats & projects", async () => {
    const user = userEvent.setup();
    currentTab = "import";
    const { container } = render(
      <DataTransferClient initialCounts={INITIAL_COUNTS} />,
    );

    const fileInput = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;

    const oversized = new File(["{}"], "big.json", {
      type: "application/json",
    });
    Object.defineProperty(oversized, "size", {
      value: MAX_IMPORT_FILE_BYTES + 1,
    });
    fireEvent.change(fileInput, { target: { files: [oversized] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("too large");

    fireEvent.change(fileInput, {
      target: {
        files: [new File(["not-json"], "bad.json", { type: "application/json" })],
      },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("not valid JSON");

    fireEvent.change(fileInput, {
      target: {
        files: [
          new File(
            [
              JSON.stringify({
                format: "wrong",
                version: "1",
                exportedAt: new Date().toISOString(),
              }),
            ],
            "schema.json",
            { type: "application/json" },
          ),
        ],
      },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("format:");

    const validFile = new File(
      [
        JSON.stringify({
          format: DATA_TRANSFER_FORMAT,
          version: "1",
          exportedAt: new Date().toISOString(),
          projects: [{ id: "p1", name: "Demo" }],
          chats: [{ id: "c1", title: "Hello", messages: [] }],
        }),
      ],
      "demo.json",
      { type: "application/json" },
    );
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    const previewBtn = await screen.findByRole("button", { name: /Preview/i });
    const emptyCounts = Object.fromEntries(
      DATA_TRANSFER_SECTIONS.map((s) => [s, { created: 0, updated: 0, skipped: 0 }]),
    );
    vi.mocked(importData).mockResolvedValueOnce({
      ok: true,
      value: {
        dryRun: true,
        counts: { ...emptyCounts, projects: { created: 1, updated: 0, skipped: 0 } },
        warnings: ["Test warning"],
      },
    } as never);

    await user.click(previewBtn);
    expect(
      await screen.findByText(/Preview Breakdown/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Test warning/i)).toBeInTheDocument();

    // Toggling a section clears stale preview summary
    await user.click(screen.getByRole("checkbox", { name: "Chats" }));
    expect(screen.queryByText(/Preview Breakdown/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Chats" }));

    vi.mocked(importData).mockResolvedValueOnce({
      ok: true,
      value: {
        dryRun: false,
        counts: {
          ...emptyCounts,
          projects: { created: 1, updated: 0, skipped: 0 },
          chats: { created: 1, updated: 0, skipped: 0 },
        },
        warnings: [],
      },
    } as never);
    vi.mocked(listChats).mockResolvedValueOnce({
      ok: true,
      value: [{ id: "c1", title: "Hello" }],
    } as never);

    await user.click(screen.getByRole("button", { name: /Import Selected/i }));
    await waitFor(() => expect(mockLoadProjects).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockLoadChats).toHaveBeenCalledTimes(1));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Import Summary")).toBeInTheDocument();
  });
});
