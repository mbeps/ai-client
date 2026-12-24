import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticatedLayout } from "@/components/shared/authenticated-layout";

const mockPush = vi.fn();
const mockReplace = vi.fn();
let mockPathname = "/";
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
  usePathname: () => mockPathname,
}));

const mockUseSession = vi.fn();
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: () => mockUseSession(),
  },
}));

vi.mock("@/components/ui/sidebar", () => ({
  SidebarProvider: ({
    children,
    className,
    defaultOpen,
  }: {
    children: React.ReactNode;
    className?: string;
    defaultOpen?: boolean;
  }) => (
    <div
      data-slot="sidebar-provider"
      data-default-open={String(defaultOpen)}
      className={className}
    >
      {children}
    </div>
  ),
  SidebarTrigger: () => <button type="button">Toggle</button>,
}));

vi.mock("@/components/shared/dynamic-breadcrumbs", () => ({
  DynamicBreadcrumbs: () => <nav>Breadcrumbs</nav>,
}));

describe("AuthenticatedLayout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = "/";
  });

  it("renders an app shell skeleton while checking session", () => {
    mockUseSession.mockReturnValue({ data: null, isPending: true });

    const { container } = render(
      <AuthenticatedLayout sidebar={<div>Sidebar</div>}>
        <div>Protected Content</div>
      </AuthenticatedLayout>,
    );

    expect(screen.getByTestId("app-shell-skeleton")).toBeInTheDocument();
    expect(screen.queryByText("Protected Content")).not.toBeInTheDocument();
    expect(container.firstChild).toHaveClass("h-dvh", "w-full", "bg-background");
  });

  it("renders content when session is authenticated with layout containment", () => {
    mockUseSession.mockReturnValue({
      data: { user: { id: "u-1", name: "User" } },
      isPending: false,
    });

    const { container } = render(
      <AuthenticatedLayout sidebar={<div>Sidebar</div>}>
        <div>Protected Content</div>
      </AuthenticatedLayout>,
    );

    expect(screen.getByText("Protected Content")).toBeInTheDocument();
    expect(screen.getByText("Sidebar")).toBeInTheDocument();

    const rootWrapper = container.firstChild as HTMLElement;
    expect(rootWrapper).toHaveClass("h-dvh", "w-full", "overflow-hidden");

    const sidebarProvider = container.querySelector(
      "[data-slot='sidebar-provider']",
    );
    expect(sidebarProvider).toHaveClass("h-full", "min-h-0");

    const main = screen.getByRole("main");
    expect(main).toHaveClass(
      "relative",
      "flex",
      "h-full",
      "min-h-0",
      "min-w-0",
      "flex-1",
      "flex-col",
      "overflow-hidden",
      "bg-background",
    );
  });

  it("forwards defaultSidebarOpen to SidebarProvider and redirects unauthenticated users with router.replace", () => {
    mockUseSession.mockReturnValue({ data: null, isPending: false });
    render(
      <AuthenticatedLayout sidebar={<div>Sidebar</div>} defaultSidebarOpen={false}>
        <div>Protected</div>
      </AuthenticatedLayout>,
    );
    expect(mockReplace).toHaveBeenCalledWith("/auth/login");

    mockUseSession.mockReturnValue({
      data: { user: { id: "u-1", name: "User" } },
      isPending: false,
    });
    const { container } = render(
      <AuthenticatedLayout sidebar={<div>Sidebar</div>} defaultSidebarOpen={false}>
        <div>Protected</div>
      </AuthenticatedLayout>,
    );
    expect(
      container.querySelector("[data-slot='sidebar-provider']"),
    ).toHaveAttribute("data-default-open", "false");
  });

  it("redirects to /settings/storage and shows banner when isStorageFull on disallowed route", () => {
    mockPathname = "/chats/123";
    mockUseSession.mockReturnValue({
      data: { user: { id: "u-1", name: "User" } },
      isPending: false,
    });

    render(
      <AuthenticatedLayout sidebar={<div>Sidebar</div>} isStorageFull>
        <div>Chat Content</div>
      </AuthenticatedLayout>,
    );

    expect(mockReplace).toHaveBeenCalledWith("/settings/storage");
    expect(screen.getByRole("alert")).toHaveTextContent(
      /App-wide storage limit reached/i,
    );
    expect(screen.getByRole("link", { name: /Manage storage/i })).toHaveAttribute(
      "href",
      "/settings/storage",
    );
  });

  it("does not redirect when isStorageFull on /settings/storage or /profile/*", () => {
    mockPathname = "/settings/storage";
    mockUseSession.mockReturnValue({
      data: { user: { id: "u-1", name: "User" } },
      isPending: false,
    });

    const { rerender } = render(
      <AuthenticatedLayout sidebar={<div>Sidebar</div>} isStorageFull>
        <div>Storage Content</div>
      </AuthenticatedLayout>,
    );

    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Manage storage/i }),
    ).not.toBeInTheDocument();

    mockPathname = "/profile/security";
    rerender(
      <AuthenticatedLayout sidebar={<div>Sidebar</div>} isStorageFull>
        <div>Profile Content</div>
      </AuthenticatedLayout>,
    );
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
