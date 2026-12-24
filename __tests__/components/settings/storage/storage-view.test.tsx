import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAgent } from "@/actions/agents/delete-agent";
import { deleteChat } from "@/actions/chats/delete-chat";
import { deleteKnowledgebase } from "@/actions/knowledgebases/delete-knowledgebase";
import { deleteProject } from "@/actions/projects/delete-project";
import { cleanupStorage } from "@/actions/settings/cleanup-storage";
import { deleteStorageItems } from "@/actions/settings/delete-storage-items";
import { getStorageSummary } from "@/actions/settings/get-storage-summary";
import { listStorageEntities } from "@/actions/settings/list-storage-entities";
import { listStorageItems } from "@/actions/settings/list-storage-items";
import { deleteWorkflow } from "@/actions/workflows/delete-workflow";
import { StorageView } from "@/components/settings/storage/storage-view";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ERROR_CODE } from "@/lib/error/error-code";
import { useAppStore } from "@/lib/store/use-app-store";
import type {
  StorageEntityListResult,
  StorageListResult,
  StorageSummary,
} from "@/types/settings/storage-stats";

const mockRefresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockRefresh,
  }),
}));

let currentQueryTab = "files";
const mockSetTab = vi.fn((next: string) => {
  currentQueryTab = next;
});

vi.mock("nuqs", () => ({
  parseAsStringLiteral: () => ({
    withDefault: () => ({}),
  }),
  useQueryState: () => [currentQueryTab, mockSetTab],
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => (
    <div data-testid="responsive-container">{children}</div>
  ),
  PieChart: ({ children }: { children: ReactNode }) => (
    <div data-testid="pie-chart">{children}</div>
  ),
  Pie: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  BarChart: ({ children }: { children: ReactNode }) => (
    <div data-testid="bar-chart">{children}</div>
  ),
  Bar: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Cell: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  Legend: () => null,
}));

vi.mock("@/actions/settings/get-storage-summary", () => ({
  getStorageSummary: vi.fn(),
}));
vi.mock("@/actions/settings/list-storage-items", () => ({
  listStorageItems: vi.fn(),
}));
vi.mock("@/actions/settings/delete-storage-items", () => ({
  deleteStorageItems: vi.fn(),
}));
vi.mock("@/actions/settings/cleanup-storage", () => ({
  cleanupStorage: vi.fn(),
}));
vi.mock("@/actions/settings/get-storage-item-url", () => ({
  getStorageItemUrl: vi.fn(),
}));
vi.mock("@/actions/settings/list-storage-entities", () => ({
  listStorageEntities: vi.fn(),
}));
vi.mock("@/actions/chats/delete-chat", () => ({
  deleteChat: vi.fn(),
}));
vi.mock("@/actions/projects/delete-project", () => ({
  deleteProject: vi.fn(),
}));
vi.mock("@/actions/workflows/delete-workflow", () => ({
  deleteWorkflow: vi.fn(),
}));
vi.mock("@/actions/knowledgebases/delete-knowledgebase", () => ({
  deleteKnowledgebase: vi.fn(),
}));
vi.mock("@/actions/agents/delete-agent", () => ({
  deleteAgent: vi.fn(),
}));

const EMPTY_SUMMARY: StorageSummary = {
  totalBytes: 0,
  uniqueBytes: 0,
  totalFiles: 0,
  bySource: {
    chat: { count: 0, bytes: 0 },
    workflow: { count: 0, bytes: 0 },
    kb: { count: 0, bytes: 0 },
    unlinked: { count: 0, bytes: 0 },
  },
  byCategory: {
    image: { count: 0, bytes: 0 },
    pdf: { count: 0, bytes: 0 },
    document: { count: 0, bytes: 0 },
    spreadsheet: { count: 0, bytes: 0 },
    other: { count: 0, bytes: 0 },
  },
  topKnowledgebases: [],
  cleanup: {
    staleUnlinkedCount: 0,
    staleUnlinkedBytes: 0,
    failedKbDocCount: 0,
    failedKbDocBytes: 0,
  },
  quota: {
    usedBytes: 0,
    maxBytes: null,
    percentUsed: 0,
    isFull: false,
  },
};

const POPULATED_SUMMARY: StorageSummary = {
  totalBytes: 4096,
  uniqueBytes: 3072,
  totalFiles: 3,
  bySource: {
    chat: { count: 1, bytes: 1024 },
    workflow: { count: 0, bytes: 0 },
    kb: { count: 1, bytes: 2048 },
    unlinked: { count: 1, bytes: 1024 },
  },
  byCategory: {
    image: { count: 1, bytes: 1024 },
    pdf: { count: 2, bytes: 3072 },
    document: { count: 0, bytes: 0 },
    spreadsheet: { count: 0, bytes: 0 },
    other: { count: 0, bytes: 0 },
  },
  topKnowledgebases: [
    { id: "kb-1", name: "Engineering Docs", count: 1, bytes: 2048 },
  ],
  cleanup: {
    staleUnlinkedCount: 1,
    staleUnlinkedBytes: 1024,
    failedKbDocCount: 0,
    failedKbDocBytes: 0,
  },
  quota: {
    usedBytes: 0,
    maxBytes: null,
    percentUsed: 0,
    isFull: false,
  },
};

const POPULATED_LIST: StorageListResult = {
  items: [
    {
      id: "doc-1",
      kind: "kb_document",
      source: "kb",
      name: "architecture.pdf",
      mimeType: "application/pdf",
      category: "pdf",
      size: 2048,
      createdAt: "2026-12-20T10:00:00.000Z",
      status: "ready",
      parentId: "kb-1",
      parentName: "Engineering Docs",
    },
  ],
  total: 1,
  page: 1,
  pageSize: 25,
};

const EMPTY_ENTITIES: StorageEntityListResult = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 25,
};

const POPULATED_ENTITIES: StorageEntityListResult = {
  items: [
    {
      id: "chat-1",
      type: "chat",
      name: "Q4 Planning Chat",
      bytes: 1024,
      fileCount: 1,
      secondaryCount: 6,
      secondaryLabel: "6 messages",
      updatedAt: "2026-12-20T10:00:00.000Z",
      deletesFiles: true,
      href: "/chats/chat-1",
    },
    {
      id: "proj-1",
      type: "project",
      name: "Roadmap Project",
      bytes: 1024,
      fileCount: 1,
      secondaryCount: 1,
      secondaryLabel: "1 chat",
      updatedAt: "2026-12-20T10:00:00.000Z",
      deletesFiles: false,
      href: "/projects/proj-1",
    },
    {
      id: "proj-2",
      type: "project",
      name: "Design System",
      bytes: 0,
      fileCount: 0,
      secondaryCount: 0,
      secondaryLabel: "0 chats",
      updatedAt: "2026-12-20T10:00:00.000Z",
      deletesFiles: false,
      href: "/projects/proj-2",
    },
    {
      id: "agent-1",
      type: "agent",
      name: "Helper Agent",
      bytes: 0,
      fileCount: 0,
      secondaryCount: 0,
      secondaryLabel: "0 chats",
      updatedAt: "2026-12-20T10:00:00.000Z",
      deletesFiles: false,
      href: "/agents/agent-1",
    },
    {
      id: "agent-2",
      type: "agent",
      name: "Reviewer Agent",
      bytes: 0,
      fileCount: 0,
      secondaryCount: 0,
      secondaryLabel: "0 chats",
      updatedAt: "2026-12-20T10:00:00.000Z",
      deletesFiles: false,
      href: "/agents/agent-2",
    },
    {
      id: "kb-1",
      type: "knowledgebase",
      name: "Engineering Docs",
      bytes: 2048,
      fileCount: 1,
      secondaryCount: 1,
      secondaryLabel: "1 document",
      updatedAt: "2026-12-20T10:00:00.000Z",
      deletesFiles: true,
      href: "/knowledgebases/kb-1",
    },
  ],
  total: 6,
  page: 1,
  pageSize: 25,
};

function renderView(
  summary = POPULATED_SUMMARY,
  list = POPULATED_LIST,
  entities = POPULATED_ENTITIES,
) {
  return render(
    <TooltipProvider>
      <StorageView
        initialSummary={summary}
        initialList={list}
        initialEntities={entities}
      />
    </TooltipProvider>,
  );
}

describe("StorageView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentQueryTab = "files";
    mockSetTab.mockImplementation((next: string) => {
      currentQueryTab = next;
    });
    vi.mocked(getStorageSummary).mockResolvedValue({
      ok: true,
      value: POPULATED_SUMMARY,
    });
    vi.mocked(listStorageItems).mockResolvedValue({
      ok: true,
      value: POPULATED_LIST,
    });
    vi.mocked(listStorageEntities).mockResolvedValue({
      ok: true,
      value: POPULATED_ENTITIES,
    });
    vi.mocked(deleteChat).mockResolvedValue({ ok: true, value: undefined });
    vi.mocked(deleteProject).mockResolvedValue({
      ok: true,
      value: { deletedCount: 2 },
    });
    vi.mocked(deleteWorkflow).mockResolvedValue({ ok: true, value: undefined });
    vi.mocked(deleteKnowledgebase).mockResolvedValue({
      ok: true,
      value: { deletedCount: 1 },
    });
    vi.mocked(deleteAgent).mockResolvedValue({
      ok: true,
      value: { deletedCount: 2 },
    });
  });

  it("renders friendly empty states, tidy badge, and unlimited Storage Limit card when user has no files", () => {
    renderView(
      EMPTY_SUMMARY,
      { items: [], total: 0, page: 1, pageSize: 25 },
      EMPTY_ENTITIES,
    );

    expect(screen.getByText("Tidy workspace")).toBeInTheDocument();
    expect(screen.getByText("Storage Limit")).toBeInTheDocument();
    expect(screen.getByText("Unlimited")).toBeInTheDocument();
    expect(
      screen.getByText("No maximum storage limit configured"),
    ).toBeInTheDocument();
    expect(screen.getByText("total used")).toBeInTheDocument();
    expect(screen.getByText("Everything looks tidy!")).toBeInTheDocument();
    expect(screen.getAllByText("No files stored yet")).toHaveLength(2);
    expect(screen.queryByTestId("pie-chart")).not.toBeInTheDocument();
  });

  it("renders singular file label, toggles distribution bar and source pills, and runs Quick Cleanup targets", async () => {
    const user = userEvent.setup();
    vi.mocked(cleanupStorage).mockResolvedValue({
      ok: true,
      value: { deletedCount: 1, freedBytes: 1024 },
    });

    const singleFileSummary: StorageSummary = {
      ...POPULATED_SUMMARY,
      totalFiles: 1,
      cleanup: {
        staleUnlinkedCount: 2,
        staleUnlinkedBytes: 2048,
        failedKbDocCount: 1,
        failedKbDocBytes: 1024,
      },
    };
    vi.mocked(getStorageSummary).mockResolvedValue({
      ok: true,
      value: singleFileSummary,
    });
    const { unmount } = renderView(singleFileSummary);

    expect(screen.getByText("across 1 file")).toBeInTheDocument();
    expect(screen.getByText(/2 files · 2\.0 KB/)).toBeInTheDocument();
    expect(screen.getByText(/1 document · 1\.0 KB/)).toBeInTheDocument();

    // Toggle source filter via distribution bar segment on and off
    const barButton = screen.getByRole("button", {
      name: /Filter by Chat Attachments/i,
    });
    await user.click(barButton);
    expect(barButton).toHaveAttribute("aria-pressed", "true");
    await user.click(barButton);
    expect(barButton).toHaveAttribute("aria-pressed", "false");

    // Toggle source filter via pill button on and off
    const pillButton = screen.getByRole("button", { name: /^Chats\s*1\.0 KB$/i });
    await user.click(pillButton);
    expect(pillButton).toHaveAttribute("aria-pressed", "true");
    await user.click(pillButton);
    expect(pillButton).toHaveAttribute("aria-pressed", "false");

    // Clean up stale unlinked uploads (plural) and cancel first, then confirm
    const cleanupButtons = screen.getAllByRole("button", {
      name: /^Clean up$/i,
    });
    await user.click(cleanupButtons[0]);
    expect(
      screen.getByText("Clean up stale unlinked uploads?"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/This permanently deletes 2 unlinked files/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Cancel/i }));

    await user.click(
      screen.getAllByRole("button", { name: /^Clean up$/i })[0],
    );
    const dialogCleanupButtons = screen.getAllByRole("button", {
      name: /^Clean up$/i,
    });
    await user.click(dialogCleanupButtons[dialogCleanupButtons.length - 1]);
    await waitFor(() => {
      expect(cleanupStorage).toHaveBeenCalledWith({
        target: "stale_unlinked",
      });
    });

    // Clean up failed KB documents (singular)
    await user.click(
      screen.getAllByRole("button", { name: /^Clean up$/i })[1],
    );
    expect(screen.getByText("Delete failed KB documents?")).toBeInTheDocument();
    expect(
      screen.getByText(
        /This permanently removes 1 failed knowledge base document/i,
      ),
    ).toBeInTheDocument();
    const confirmFailedButtons = screen.getAllByRole("button", {
      name: /^Clean up$/i,
    });
    await user.click(confirmFailedButtons[confirmFailedButtons.length - 1]);
    await waitFor(() => {
      expect(cleanupStorage).toHaveBeenCalledWith({
        target: "failed_kb_docs",
      });
    });

    unmount();
    // Verify singular stale unlinked dialog copy and plural failed KB docs copy
    const alternateSummary: StorageSummary = {
      ...POPULATED_SUMMARY,
      cleanup: {
        staleUnlinkedCount: 1,
        staleUnlinkedBytes: 512,
        failedKbDocCount: 2,
        failedKbDocBytes: 2048,
      },
    };
    vi.mocked(getStorageSummary).mockResolvedValue({
      ok: true,
      value: alternateSummary,
    });
    renderView(alternateSummary);
    expect(screen.getByText(/2 documents · 2\.0 KB/)).toBeInTheDocument();

    await user.click(
      screen.getAllByRole("button", { name: /^Clean up$/i })[0],
    );
    expect(
      screen.getByText(/This permanently deletes 1 unlinked file/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Cancel/i }));

    await user.click(
      screen.getAllByRole("button", { name: /^Clean up$/i })[1],
    );
    expect(
      screen.getByText(
        /This permanently removes 2 failed knowledge base documents/i,
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Cancel/i }));
  });

  it("renders donut and bar charts, cleanup prompt, top KB, and file rows", () => {
    renderView();

    expect(screen.getByTestId("pie-chart")).toBeInTheDocument();
    expect(screen.getByTestId("bar-chart")).toBeInTheDocument();
    expect(screen.getByText("1.0 KB ready to clean")).toBeInTheDocument();
    expect(screen.getByText("Stale unlinked uploads")).toBeInTheDocument();
    expect(screen.getByText("architecture.pdf")).toBeInTheDocument();
    expect(
      screen.getAllByText("Engineering Docs").length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Estimated physical size:/)).toBeInTheDocument();
  });

  it("switches to Chats & Spaces tab and shows linked vs destructive badges", async () => {
    const user = userEvent.setup();
    const { rerender } = renderView();

    await user.click(screen.getByRole("tab", { name: /Chats & Spaces/i }));
    expect(mockSetTab).toHaveBeenCalledWith("spaces");

    rerender(
      <TooltipProvider>
        <StorageView
          initialSummary={POPULATED_SUMMARY}
          initialList={POPULATED_LIST}
          initialEntities={POPULATED_ENTITIES}
        />
      </TooltipProvider>,
    );

    expect(screen.getByText("Manage Chats & Spaces")).toBeInTheDocument();
    expect(screen.getByText("Q4 Planning Chat")).toBeInTheDocument();
    expect(screen.getByText("Roadmap Project")).toBeInTheDocument();
    expect(screen.getByText("Linked")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Delete Roadmap Project" }),
    );
    expect(screen.getByText("Delete project?")).toBeInTheDocument();
    expect(
      screen.getByText(/Your chats and uploaded files are kept/i),
    ).toBeInTheDocument();
  });

  it("preserves file selection when deleteStorageItems fails", async () => {
    const user = userEvent.setup();
    vi.mocked(deleteStorageItems).mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "Boom" },
    });

    renderView();

    const checkbox = screen.getByRole("checkbox", {
      name: "Select architecture.pdf",
    });
    await user.click(checkbox);
    expect(checkbox).toBeChecked();

    await user.click(screen.getByRole("button", { name: /Delete \(2\.0 KB\)/i }));
    await user.click(screen.getByRole("button", { name: /^Delete$/i }));

    await waitFor(() => {
      expect(deleteStorageItems).toHaveBeenCalledWith({
        items: [{ id: "doc-1", kind: "kb_document" }],
      });
    });
    expect(checkbox).toBeChecked();
  });

  it("batches entity deletes by type and syncs useAppStore", async () => {
    const user = userEvent.setup();
    currentQueryTab = "spaces";
    const deleteAgentSpy = vi.fn();
    const loadProjectsSpy = vi.fn().mockResolvedValue(true);
    useAppStore.setState({
      chats: {
        "chat-1": {
          id: "chat-1",
          title: "Q4 Planning Chat",
          messages: {},
          currentLeafId: null,
          updatedAt: "2026-12-20T10:00:00.000Z",
        } as never,
      },
      deleteAgent: deleteAgentSpy,
      loadProjects: loadProjectsSpy,
    });

    renderView();

    await user.click(
      screen.getByRole("checkbox", { name: "Select all items on this page" }),
    );
    await user.click(screen.getByRole("button", { name: /Delete \(6/i }));
    await user.click(screen.getByRole("button", { name: /^Delete$/i }));

    await waitFor(() => {
      expect(deleteAgent).toHaveBeenCalledTimes(1);
      expect(deleteAgent).toHaveBeenCalledWith(["agent-1", "agent-2"]);
      expect(deleteProject).toHaveBeenCalledTimes(1);
      expect(deleteProject).toHaveBeenCalledWith(["proj-1", "proj-2"]);
      expect(deleteKnowledgebase).toHaveBeenCalledTimes(1);
      expect(deleteKnowledgebase).toHaveBeenCalledWith(["kb-1"]);
      expect(deleteChat).toHaveBeenCalledWith("chat-1");
    });

    expect(deleteAgentSpy).toHaveBeenCalledWith("agent-1");
    expect(deleteAgentSpy).toHaveBeenCalledWith("agent-2");
    expect(loadProjectsSpy).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().chats["chat-1"]).toBeUndefined();
  });

  it("fires only one fetch when searching after navigating to page 2", async () => {
    const user = userEvent.setup();
    const page1List: StorageListResult = {
      ...POPULATED_LIST,
      total: 30,
      page: 1,
      pageSize: 25,
    };
    renderView(POPULATED_SUMMARY, page1List, POPULATED_ENTITIES);

    vi.mocked(listStorageItems).mockClear();
    await user.click(screen.getByRole("button", { name: /Next/i }));
    await waitFor(() => {
      expect(listStorageItems).toHaveBeenCalledTimes(1);
    });

    vi.mocked(listStorageItems).mockClear();
    await user.type(screen.getByLabelText("Search files"), "abc");

    await waitFor(
      () => {
        expect(listStorageItems).toHaveBeenCalledTimes(1);
      },
      { timeout: 1000 },
    );
    expect(listStorageItems).toHaveBeenCalledWith(
      expect.objectContaining({ search: "abc", page: 1 }),
    );
  });

  it("discards stale out-of-order listStorageItems responses", async () => {
    const user = userEvent.setup();
    let resolveFirst!: (val: { ok: true; value: StorageListResult }) => void;
    let resolveSecond!: (val: { ok: true; value: StorageListResult }) => void;

    vi.mocked(listStorageItems)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );

    renderView();

    await user.click(
      screen.getByRole("button", { name: /Filter by Chat Attachments/i }),
    );
    await user.click(
      screen.getByRole("button", { name: /Filter by Knowledge Bases/i }),
    );

    await act(async () => {
      resolveSecond({
        ok: true,
        value: {
          ...POPULATED_LIST,
          items: [
            {
              ...POPULATED_LIST.items[0],
              id: "fresh-doc",
              name: "fresh-result.pdf",
            },
          ],
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByText("fresh-result.pdf")).toBeInTheDocument();
    });

    await act(async () => {
      resolveFirst({
        ok: true,
        value: {
          ...POPULATED_LIST,
          items: [
            {
              ...POPULATED_LIST.items[0],
              id: "stale-doc",
              name: "stale-result.pdf",
            },
          ],
        },
      });
    });

    expect(screen.getByText("fresh-result.pdf")).toBeInTheDocument();
    expect(screen.queryByText("stale-result.pdf")).not.toBeInTheDocument();
  });

  it("renders per-user capacity meter next to Quick Cleanup with available storage, threshold colors, and zero-file helper message when full", () => {
    const fullEmptySummary: StorageSummary = {
      ...EMPTY_SUMMARY,
      quota: {
        usedBytes: 1024 * 1024,
        maxBytes: 1024 * 1024,
        percentUsed: 100,
        isFull: true,
      },
    };

    const { unmount } = renderView(
      fullEmptySummary,
      { items: [], total: 0, page: 1, pageSize: 25 },
      EMPTY_ENTITIES,
    );

    expect(screen.getAllByText("Storage Limit")).toHaveLength(1);
    const storageLimitCard = screen
      .getByText("Storage Limit")
      .closest("[data-slot='card']") as HTMLElement;
    expect(storageLimitCard).toHaveTextContent("0 B");
    expect(storageLimitCard).toHaveTextContent("available of 1.0 MB");
    expect(storageLimitCard).toHaveTextContent("1.0 MB / 1.0 MB (100%)");
    expect(
      screen.getByRole("progressbar", { name: "Storage capacity" }),
    ).toHaveAttribute("aria-valuenow", "100");
    expect(
      screen.getByText(/Your workspace has no files to delete/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/other accounts/i),
    ).not.toBeInTheDocument();
    unmount();

    for (const [percentUsed, expectedClass, expectedAvailable] of [
      [80, "bg-amber-500", "200 B"],
      [92, "bg-orange-500", "80 B"],
      [20, "bg-primary", "800 B"],
    ] as const) {
      const view = renderView({
        ...POPULATED_SUMMARY,
        quota: {
          usedBytes: percentUsed * 10,
          maxBytes: 1000,
          percentUsed,
          isFull: false,
        },
      });
      expect(screen.getAllByText("Storage Limit")).toHaveLength(1);
      const card = screen
        .getByText("Storage Limit")
        .closest("[data-slot='card']") as HTMLElement;
      expect(card).toHaveTextContent(expectedAvailable);
      expect(card).toHaveTextContent("available of 1000 B");
      expect(screen.getByRole("progressbar").firstChild).toHaveClass(
        expectedClass,
      );
      view.unmount();
    }
  });

  it("calls router.refresh() when summary.quota.isFull flips after deleting a file", async () => {
    const user = userEvent.setup();
    vi.mocked(deleteStorageItems).mockResolvedValueOnce({
      ok: true,
      value: { deletedCount: 1, freedBytes: 2048 },
    });
    vi.mocked(getStorageSummary).mockResolvedValueOnce({
      ok: true,
      value: {
        ...POPULATED_SUMMARY,
        quota: {
          usedBytes: 512,
          maxBytes: 1024,
          percentUsed: 50,
          isFull: false,
        },
      },
    });

    renderView({
      ...POPULATED_SUMMARY,
      quota: {
        usedBytes: 1024,
        maxBytes: 1024,
        percentUsed: 100,
        isFull: true,
      },
    });

    const checkbox = screen.getByRole("checkbox", {
      name: "Select architecture.pdf",
    });
    await user.click(checkbox);
    await user.click(screen.getByRole("button", { name: /Delete \(2\.0 KB\)/i }));
    await user.click(screen.getByRole("button", { name: /^Delete$/i }));

    await waitFor(() => {
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });
  });
});
