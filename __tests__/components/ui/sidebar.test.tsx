import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Sidebar,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarInput,
  SidebarInset,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { UI_CONFIG } from "@/config/ui";

const IsMobile = vi.hoisted(() => vi.fn(() => false));
vi.mock("@/hooks/use-is-mobile", () => ({ useIsMobile: IsMobile }));

const { COOKIE_NAME: CookieName, KEYBOARD_SHORTCUT: Shortcut } =
  UI_CONFIG.SIDEBAR;

beforeEach(() => IsMobile.mockReturnValue(false));
afterEach(() => {
  document.cookie = `${CookieName}=; path=/; max-age=0`;
  vi.restoreAllMocks();
});

describe("Sidebar state", () => {
  it("requires a provider", () => {
    expect(() => render(<SidebarTrigger />)).toThrow(
      "useSidebar must be used within a SidebarProvider.",
    );
  });

  it("toggles the desktop sidebar from the trigger, rail and keyboard", () => {
    const OnTriggerClick = vi.fn();
    render(
      <SidebarProvider>
        <SidebarTrigger
          onClick={OnTriggerClick}
          aria-label="Toggle navigation"
        />
        <Sidebar data-testid="navigation">
          <SidebarRail />
        </Sidebar>
      </SidebarProvider>,
    );
    const SidebarRoot = screen
      .getByTestId("navigation")
      .closest('[data-slot="sidebar"]');
    expect(SidebarRoot).toHaveAttribute("data-state", "expanded");

    fireEvent.click(screen.getByRole("button", { name: "Toggle navigation" }));
    expect(OnTriggerClick).toHaveBeenCalledOnce();
    expect(SidebarRoot).toHaveAttribute("data-collapsible", "offcanvas");
    expect(document.cookie).toContain(`${CookieName}=false`);

    fireEvent.keyDown(window, { key: Shortcut });
    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
    expect(SidebarRoot).toHaveAttribute("data-state", "collapsed");

    expect(fireEvent.keyDown(window, { key: Shortcut, ctrlKey: true })).toBe(
      false,
    );
    expect(SidebarRoot).toHaveAttribute("data-state", "expanded");
    expect(document.cookie).toContain(`${CookieName}=true`);

    fireEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
    expect(SidebarRoot).toHaveAttribute("data-state", "collapsed");
    expect(fireEvent.keyDown(window, { key: Shortcut, metaKey: true })).toBe(
      false,
    );
    expect(SidebarRoot).toHaveAttribute("data-state", "expanded");
  });

  it("notifies the owner of a controlled sidebar without changing it internally", () => {
    const OnOpenChange = vi.fn();
    function OpenSidebar() {
      const { setOpen } = useSidebar();
      return (
        <button type="button" onClick={() => setOpen(true)}>
          Open navigation
        </button>
      );
    }

    render(
      <SidebarProvider open={false} onOpenChange={OnOpenChange}>
        <OpenSidebar />
        <Sidebar
          side="right"
          variant="floating"
          collapsible="icon"
          data-testid="navigation"
        />
      </SidebarProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));
    expect(OnOpenChange).toHaveBeenCalledWith(true);
    const SidebarRoot = screen
      .getByTestId("navigation")
      .closest('[data-slot="sidebar"]');
    expect(SidebarRoot).toHaveAttribute("data-state", "collapsed");
    expect(SidebarRoot).toHaveAttribute("data-side", "right");
    expect(SidebarRoot).toHaveAttribute("data-variant", "floating");
  });

  it("opens and closes the mobile drawer without persisting desktop state", async () => {
    IsMobile.mockReturnValue(true);
    function MobileLink() {
      const { setOpenMobile } = useSidebar();
      return (
        <SidebarMenuButton
          tooltip="Mobile tooltip"
          onClick={() => setOpenMobile(false)}
        >
          Mobile link
        </SidebarMenuButton>
      );
    }
    render(
      <SidebarProvider>
        <SidebarTrigger />
        <Sidebar>
          <MobileLink />
        </Sidebar>
      </SidebarProvider>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
    const Drawer = await screen.findByRole("dialog", { name: "Sidebar" });
    expect(Drawer).toHaveAttribute("data-mobile", "true");
    expect(screen.getByRole("button", { name: "Mobile link" })).toBeVisible();
    expect(document.cookie).not.toContain(CookieName);
    fireEvent.click(screen.getByRole("button", { name: "Mobile link" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("renders a persistent sidebar and keeps the primary content in a main landmark", () => {
    render(
      <SidebarProvider defaultOpen={false}>
        <Sidebar collapsible="none" data-testid="persistent">
          <SidebarInput aria-label="Filter navigation" />
        </Sidebar>
        <SidebarInset>Page content</SidebarInset>
      </SidebarProvider>,
    );
    expect(screen.getByTestId("persistent")).toContainElement(
      screen.getByRole("textbox", { name: "Filter navigation" }),
    );
    expect(screen.getByRole("main")).toHaveTextContent("Page content");
  });
});

describe("Sidebar menu", () => {
  it("supports semantic groups, active links, actions and submenus", () => {
    render(
      <SidebarProvider>
        <SidebarGroupLabel>Group</SidebarGroupLabel>
        <SidebarGroupLabel asChild>
          <h2>Navigation</h2>
        </SidebarGroupLabel>
        <SidebarGroupAction aria-label="Add group" />
        <SidebarGroupAction asChild>
          <a href="#manage">Edit group</a>
        </SidebarGroupAction>
        <SidebarGroupContent>
          <ul>
            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive size="lg">
                <a href="#current">Current section</a>
              </SidebarMenuButton>
              <SidebarMenuBadge>3</SidebarMenuBadge>
              <SidebarMenuAction showOnHover aria-label="Edit section" />
              <SidebarMenuAction asChild>
                <a href="#more">More</a>
              </SidebarMenuAction>
              <SidebarMenuSub>
                <SidebarMenuSubItem>
                  <SidebarMenuSubButton href="#activity">
                    Activity
                  </SidebarMenuSubButton>
                  <SidebarMenuSubButton asChild size="sm" isActive>
                    <a href="#history">History</a>
                  </SidebarMenuSubButton>
                </SidebarMenuSubItem>
              </SidebarMenuSub>
            </SidebarMenuItem>
          </ul>
        </SidebarGroupContent>
      </SidebarProvider>,
    );

    expect(screen.getByRole("heading", { name: "Navigation" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Add group" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Edit group" })).toHaveAttribute(
      "href",
      "#manage",
    );
    expect(
      screen.getByRole("link", { name: "Current section" }),
    ).toHaveAttribute("data-active", "true");
    expect(screen.getByText("3")).toHaveAttribute("data-sidebar", "menu-badge");
    expect(screen.getByRole("button", { name: "Edit section" })).toHaveClass(
      "md:opacity-0",
    );
    expect(screen.getByRole("link", { name: "More" })).toHaveAttribute(
      "data-sidebar",
      "menu-action",
    );
    expect(screen.getByRole("link", { name: "Activity" })).toHaveAttribute(
      "data-size",
      "md",
    );
    expect(screen.getByRole("link", { name: "History" })).toHaveAttribute(
      "data-size",
      "sm",
    );
  });

  it("displays a tooltip when the desktop menu is collapsed", async () => {
    render(
      <SidebarProvider defaultOpen={false}>
        <SidebarMenuButton tooltip="Open activity">Activity</SidebarMenuButton>
        <SidebarMenuButton tooltip={{ children: "Open history" }}>
          History
        </SidebarMenuButton>
      </SidebarProvider>,
    );
    fireEvent.focus(screen.getByRole("button", { name: "Activity" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Open activity",
    );
    fireEvent.blur(screen.getByRole("button", { name: "Activity" }));
    fireEvent.focus(screen.getByRole("button", { name: "History" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Open history",
    );
  });

  it("renders configurable loading placeholders", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.25);
    render(
      <>
        <SidebarMenuSkeleton showIcon data-testid="with-icon" />
        <SidebarMenuSkeleton data-testid="text-only" />
      </>,
    );
    const WithIcon = screen.getByTestId("with-icon");
    expect(
      WithIcon.querySelector('[data-sidebar="menu-skeleton-icon"]'),
    ).toBeVisible();
    expect(
      WithIcon.querySelector('[data-sidebar="menu-skeleton-text"]'),
    ).toHaveStyle("--skeleton-width: 60%");
    expect(
      screen
        .getByTestId("text-only")
        .querySelector('[data-sidebar="menu-skeleton-icon"]'),
    ).toBeNull();
  });
});
