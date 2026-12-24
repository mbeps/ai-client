import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithNuqs as render } from "@/__tests__/test-utils/nuqs-wrapper";
import ConnectorsPage from "@/app/settings/connectors/page";
import type { McpServer } from "@/types/mcp/mcp-server";

const mockReplace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

const mockToastError = vi.hoisted(() => vi.fn());
const mockToastSuccess = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: { error: mockToastError, success: mockToastSuccess },
}));

const mockLoadMcpServers = vi.fn();

const mockServers: McpServer[] = [
  {
    id: "srv-3",
    userId: "user-1",
    name: "Mock Public Tools",
    url: "https://example.com/mcp",
    enabled: false,
    isPublic: false,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-03-01"), // Most recently updated
  },
  {
    id: "srv-1",
    userId: "user-1",
    name: "Excel MCP",
    url: "http://127.0.0.1:8765/mcp",
    enabled: true,
    isPublic: false,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"), // Oldest
  },
  {
    id: "srv-2",
    userId: "user-1",
    name: "Maruf",
    url: "https://www.maruf-bepary.com/api/mcp",
    enabled: false,
    isPublic: false,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-02-01"), // Middle
  },
];

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (state: any) => any) =>
    selector({
      mcpServers: mockServers,
      loadMcpServers: mockLoadMcpServers,
      loadError: null,
    }),
}));

describe("ConnectorsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, "", "/settings/connectors");
  });

  it("renders MCP servers in alphabetical order regardless of updatedAt recency", () => {
    const { container } = render(<ConnectorsPage />);

    expect(screen.getByText("Connectors")).toBeInTheDocument();
    expect(mockLoadMcpServers).toHaveBeenCalled();

    // Check headings of the rendered server cards
    const serverHeadings = container.querySelectorAll("h3");
    const names = Array.from(serverHeadings).map((h) => h.textContent);

    expect(names).toEqual(["Excel MCP", "Maruf", "Mock Public Tools"]);
  });

  it("toasts OAuth error and strips oauth/error/error_description/ref query params", () => {
    window.history.replaceState(
      {},
      "",
      "/settings/connectors?error=oauth_rejected&error_description=Access%20denied&ref=abc123",
    );
    render(<ConnectorsPage />);

    expect(mockToastError).toHaveBeenCalledWith(
      "OAuth connection failed: Access denied (Ref: abc123)",
    );
    expect(mockReplace).toHaveBeenCalledWith("/settings/connectors", {
      scroll: false,
    });
  });
});

