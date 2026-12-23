import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const setOpenMobileMock = vi.fn();
let mockIsMobile = false;
let mockOpenMobile = false;

vi.mock("@/components/ui/sidebar", () => ({
  useSidebar: () => ({
    isMobile: mockIsMobile,
    openMobile: mockOpenMobile,
    setOpenMobile: setOpenMobileMock,
  }),
}));

import { MobileSidebarDrawer } from "@/components/sidebar/mobile-sidebar-drawer";

describe("MobileSidebarDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsMobile = false;
    mockOpenMobile = false;
  });

  it("renders dialog when mobile and open", () => {
    mockIsMobile = true;
    mockOpenMobile = true;

    render(
      <MobileSidebarDrawer>
        <div>Drawer body</div>
      </MobileSidebarDrawer>,
    );

    expect(screen.getByRole("dialog", { name: "Navigation" })).toBeVisible();
    expect(screen.getByText("Drawer body")).toBeVisible();
  });

  it("closes open mobile state when switching to desktop", () => {
    mockIsMobile = false;
    mockOpenMobile = true;

    render(
      <MobileSidebarDrawer>
        <div>Drawer body</div>
      </MobileSidebarDrawer>,
    );

    expect(setOpenMobileMock).toHaveBeenCalledWith(false);
    expect(
      screen.queryByRole("dialog", { name: "Navigation" }),
    ).not.toBeInTheDocument();
  });

  it("restores focus to sidebar trigger on close when trigger exists", async () => {
    mockIsMobile = true;
    mockOpenMobile = true;

    const { rerender } = render(
      <>
        <button type="button" data-sidebar="trigger">
          Toggle Sidebar
        </button>
        <MobileSidebarDrawer>
          <div>Drawer body</div>
        </MobileSidebarDrawer>
      </>,
    );

    const trigger = screen.getByRole("button", {
      name: "Toggle Sidebar",
      hidden: true,
    });
    expect(trigger).not.toHaveFocus();

    mockOpenMobile = false;
    rerender(
      <>
        <button type="button" data-sidebar="trigger">
          Toggle Sidebar
        </button>
        <MobileSidebarDrawer>
          <div>Drawer body</div>
        </MobileSidebarDrawer>
      </>,
    );

    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });

  it("handles closing cleanly when no sidebar trigger exists", () => {
    mockIsMobile = true;
    mockOpenMobile = true;

    const { rerender } = render(
      <MobileSidebarDrawer>
        <div>Drawer body</div>
      </MobileSidebarDrawer>,
    );

    mockOpenMobile = false;
    expect(() =>
      rerender(
        <MobileSidebarDrawer>
          <div>Drawer body</div>
        </MobileSidebarDrawer>,
      ),
    ).not.toThrow();
  });
});
