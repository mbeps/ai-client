import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithNuqs as render } from "@/__tests__/test-utils/nuqs-wrapper";
import { ResourceListPage } from "@/components/shared/resource-list-page";
import type { SortableResource } from "@/types/sortable-resource";

let mockLoadError: string | null = null;

vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: (selector: (state: { loadError: string | null }) => unknown) =>
    selector({ loadError: mockLoadError }),
}));

interface TestItem extends SortableResource {
  name: string;
}

const mockItems: TestItem[] = [
  {
    id: "1",
    name: "Resource One",
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  },
  {
    id: "2",
    name: "Resource Two",
    updatedAt: new Date("2026-01-02T00:00:00Z"),
  },
];

describe("ResourceListPage", () => {
  beforeEach(() => {
    mockLoadError = null;
  });

  it("renders banner inside PageContainer when banner prop is provided", () => {
    render(
      <ResourceListPage
        banner={<div data-testid="test-banner">Warning: No Models Available</div>}
        icon={<span>Icon</span>}
        title="Test Resources"
        description="Manage test resources"
        items={mockItems}
        emptyStateMessage="No resources found"
        renderCard={(item) => <div key={item.id}>{item.name}</div>}
      />,
    );

    const banner = screen.getByTestId("test-banner");
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveTextContent("Warning: No Models Available");

    // Banner is inside page-container before page-header
    const pageContainer = banner.closest("[data-slot='page-container-content']");
    expect(pageContainer).toBeInTheDocument();
    expect(screen.getByText("Test Resources")).toBeInTheDocument();
  });

  it("does not render banner when banner prop is omitted", () => {
    render(
      <ResourceListPage
        icon={<span>Icon</span>}
        title="Test Resources"
        description="Manage test resources"
        items={mockItems}
        emptyStateMessage="No resources found"
        renderCard={(item) => <div key={item.id}>{item.name}</div>}
      />,
    );

    expect(screen.queryByTestId("test-banner")).not.toBeInTheDocument();
    expect(screen.getByText("Test Resources")).toBeInTheDocument();
  });

  it("renders 2 columns grid when columns prop is 2", () => {
    const { container } = render(
      <ResourceListPage
        icon={<span>Icon</span>}
        title="Test Resources"
        description="Manage test resources"
        items={mockItems}
        columns={2}
        emptyStateMessage="No resources found"
        renderCard={(item) => <div key={item.id}>{item.name}</div>}
      />,
    );

    const grid = container.querySelector(".md\\:grid-cols-2");
    expect(grid).toBeInTheDocument();
  });

  it("sorts by updatedAt descending by default when sortFn is omitted", () => {
    const { container } = render(
      <ResourceListPage
        icon={<span>Icon</span>}
        title="Test Resources"
        description="Manage test resources"
        items={mockItems}
        emptyStateMessage="No resources found"
        renderCard={(item) => (
          <div data-testid={`card-${item.id}`}>{item.name}</div>
        )}
      />,
    );

    const cards = container.querySelectorAll("[data-testid^='card-']");
    expect(cards[0]).toHaveTextContent("Resource Two"); // 2026-01-02
    expect(cards[1]).toHaveTextContent("Resource One"); // 2026-01-01
  });

  it("applies custom sortFn when provided", () => {
    // Custom sort: reverse alphabetical by name or sort by id ascending
    const customSort = (items: TestItem[]) =>
      [...items].sort((a, b) => a.id.localeCompare(b.id));

    const { container } = render(
      <ResourceListPage
        icon={<span>Icon</span>}
        title="Test Resources"
        description="Manage test resources"
        items={mockItems}
        emptyStateMessage="No resources found"
        sortFn={customSort}
        renderCard={(item) => (
          <div data-testid={`card-${item.id}`}>{item.name}</div>
        )}
      />,
    );

    const cards = container.querySelectorAll("[data-testid^='card-']");
    expect(cards[0]).toHaveTextContent("Resource One"); // id 1
    expect(cards[1]).toHaveTextContent("Resource Two"); // id 2
  });

  it("renders skeleton card grid when isLoading is true", () => {
    render(
      <ResourceListPage
        icon={<span>Icon</span>}
        title="Test Resources"
        description="Manage test resources"
        items={[]}
        emptyStateMessage="No resources found"
        isLoading={true}
      />,
    );

    expect(screen.getByTestId("resource-list-skeleton")).toBeInTheDocument();
    expect(screen.queryByText("No resources found")).not.toBeInTheDocument();
  });

  it("filters by search, customFilterFn, supports renderList, onMount, and loadError", () => {
    mockLoadError = "Failed to load items";
    const onMount = vi.fn();

    render(
      <ResourceListPage
        icon={<span>Icon</span>}
        title="Test Resources"
        description="Manage test resources"
        items={mockItems}
        emptyStateMessage="No resources found"
        onMount={onMount}
        filterFn={(item, q) => item.name.toLowerCase().includes(q.toLowerCase())}
        customFilterFn={(item) => item.id !== "0"}
        renderList={(items) => (
          <ul data-testid="custom-list">
            {items.map((i) => (
              <li key={i.id}>{i.name}</li>
            ))}
          </ul>
        )}
      />,
    );

    expect(onMount).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toHaveTextContent("Failed to load items");
    expect(screen.getByTestId("custom-list")).toBeInTheDocument();
    expect(screen.getByText("Resource One")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Search..."), {
      target: { value: "Two" },
    });

    expect(screen.queryByText("Resource One")).not.toBeInTheDocument();
    expect(screen.getByText("Resource Two")).toBeInTheDocument();
  });
});
