import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ResponsiveMenu } from "@/components/shared/responsive-menu";
import type { MenuItem } from "@/types/components/shared/responsive-menu";

beforeAll(() => {
  if (typeof window !== "undefined") {
    if (!window.HTMLElement.prototype.setPointerCapture) {
      window.HTMLElement.prototype.setPointerCapture = () => {};
    }
    if (!window.HTMLElement.prototype.releasePointerCapture) {
      window.HTMLElement.prototype.releasePointerCapture = () => {};
    }
    if (!window.HTMLElement.prototype.hasPointerCapture) {
      window.HTMLElement.prototype.hasPointerCapture = () => false;
    }
    if (!window.HTMLElement.prototype.scrollIntoView) {
      window.HTMLElement.prototype.scrollIntoView = () => {};
    }
  }
});

afterEach(() => {
  document.body.style.pointerEvents = "auto";
});

describe("ResponsiveMenu", () => {
  describe("Desktop DropdownMenu (isMobile=false)", () => {
    it("renders trigger, opens menu with links, and triggers onClick on action item", async () => {
      const user = userEvent.setup();
      const onActionClick = vi.fn();
      const testItems: MenuItem[] = [
        {
          label: "Link Item",
          href: "/target-path",
        },
        {
          label: "Action Item",
          onClick: onActionClick,
        },
        {
          label: "Combined Item",
          href: "/combined-path",
          onClick: vi.fn(),
        },
        {
          label: "Destructive Item",
          onClick: vi.fn(),
          isDestructive: true,
        },
        {
          label: "Hidden Item",
          onClick: vi.fn(),
          hidden: true,
        },
      ];

      render(
        <ResponsiveMenu
          title="Test Menu"
          items={testItems}
          isMobile={false}
        />,
      );

      const trigger = screen.getByRole("button", { name: "Test Menu" });
      await user.click(trigger);

      // Link Item renders as an anchor with menuitem role due to asChild
      const linkItem = screen.getByRole("menuitem", { name: /link item/i });
      expect(linkItem).toBeInTheDocument();
      expect(linkItem.tagName.toLowerCase()).toBe("a");
      expect(linkItem).toHaveAttribute("href", "/target-path");

      // Combined Item should also render as an anchor with href
      const combinedItem = screen.getByRole("menuitem", { name: /combined item/i });
      expect(combinedItem).toBeInTheDocument();
      expect(combinedItem.tagName.toLowerCase()).toBe("a");
      expect(combinedItem).toHaveAttribute("href", "/combined-path");

      // Hidden Item should not be rendered
      expect(screen.queryByText(/hidden item/i)).not.toBeInTheDocument();

      // Action Item click triggers callback
      const actionItem = screen.getByRole("menuitem", { name: /action item/i });
      expect(actionItem).toBeInTheDocument();
      await user.click(actionItem);
      expect(onActionClick).toHaveBeenCalledTimes(1);
    });

    it("renders subItems as a nested submenu, skips all-hidden submenus, and supports separators", async () => {
      const user = userEvent.setup();
      const onJsonClick = vi.fn();
      const items: MenuItem[] = [
        {
          label: "Export",
          separator: true,
          subItems: [
            { label: "JSON", onClick: onJsonClick },
            { label: "Hidden Sub", onClick: vi.fn(), hidden: true },
          ],
        },
        {
          label: "Empty Sub",
          subItems: [{ label: "Hidden Only", onClick: vi.fn(), hidden: true }],
        },
      ];

      render(
        <ResponsiveMenu title="Submenu Test" items={items} isMobile={false} />,
      );

      await user.click(screen.getByRole("button", { name: "Submenu Test" }));
      expect(screen.queryByText("Empty Sub")).not.toBeInTheDocument();

      const subTrigger = screen.getByRole("menuitem", { name: /export/i });
      await user.hover(subTrigger);

      const jsonItem = await screen.findByRole("menuitem", { name: /^json$/i });
      expect(screen.queryByText("Hidden Sub")).not.toBeInTheDocument();
      await user.keyboard("{ArrowRight}{Enter}");
      expect(onJsonClick).toHaveBeenCalledTimes(1);
    });

    it("falls back to 'Open menu' aria-label when title is empty", () => {
      render(<ResponsiveMenu title="" items={[]} isMobile={false} />);
      expect(
        screen.getByRole("button", { name: "Open menu" }),
      ).toBeInTheDocument();
    });
  });

  describe("Mobile Drawer (isMobile=true)", () => {
    const mobileItems: MenuItem[] = [
      {
        label: "Mobile Link",
        href: "/mobile-path",
      },
      {
        label: "Mobile Action",
        onClick: vi.fn(),
        isDestructive: true,
      },
      {
        label: "Mobile Combined",
        href: "/mobile-combined",
        onClick: vi.fn(),
        isDestructive: true,
      },
      {
        label: "Export",
        subItems: [
          {
            label: "JSON",
            mobileLabel: "Export as JSON",
            onClick: vi.fn(),
          },
          {
            label: "Markdown",
            onClick: vi.fn(),
          },
          {
            label: "Hidden Sub",
            onClick: vi.fn(),
            hidden: true,
          },
        ],
      },
      {
        label: "Hidden Item",
        onClick: vi.fn(),
        hidden: true,
      },
    ];

    it("renders drawer trigger, flattens subItems using mobileLabel or label, and hides hidden items", async () => {
      const user = userEvent.setup();
      render(
        <ResponsiveMenu
          title="Mobile Menu Title"
          items={mobileItems}
          isMobile={true}
        />,
      );

      const trigger = screen.getByRole("button", { name: "Mobile Menu Title" });
      await user.click(trigger);

      // Mobile drawer links
      const link = screen.getByRole("link", { name: /mobile link/i });
      expect(link).toBeInTheDocument();
      expect(link).toHaveAttribute("href", "/mobile-path");

      const combinedLink = screen.getByRole("link", { name: /mobile combined/i });
      expect(combinedLink).toBeInTheDocument();
      expect(combinedLink).toHaveAttribute("href", "/mobile-combined");

      // Action buttons
      const actionBtn = screen.getByRole("button", { name: /mobile action/i });
      expect(actionBtn).toBeInTheDocument();

      // Flattened subItems render directly in the drawer without parent trigger
      expect(screen.queryByRole("button", { name: /^export$/i })).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Export as JSON" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Markdown" }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/hidden sub/i)).not.toBeInTheDocument();

      // Hidden Item should not be in the document
      expect(screen.queryByText(/hidden item/i)).not.toBeInTheDocument();
    });

    it("triggers onClick on mobile drawer link item click", async () => {
      const user = userEvent.setup();
      const onCombinedClick = vi.fn();
      render(
        <ResponsiveMenu
          title="Mobile Menu"
          items={[
            {
              label: "Clickable Link Item",
              href: "/mobile-link",
              onClick: onCombinedClick,
            },
          ]}
          isMobile={true}
        />,
      );

      await user.click(screen.getByRole("button", { name: "Mobile Menu" }));
      await user.click(
        screen.getByRole("link", { name: /clickable link item/i }),
      );
      expect(onCombinedClick).toHaveBeenCalledTimes(1);
    });

    it("triggers onClick on mobile drawer action item click", async () => {
      const user = userEvent.setup();
      const onActionClick = vi.fn();
      render(
        <ResponsiveMenu
          title="Mobile Menu"
          items={[
            {
              label: "Clickable Action Item",
              onClick: onActionClick,
            },
          ]}
          isMobile={true}
        />,
      );

      await user.click(screen.getByRole("button", { name: "Mobile Menu" }));
      await user.click(
        screen.getByRole("button", { name: /clickable action item/i }),
      );
      expect(onActionClick).toHaveBeenCalledTimes(1);
    });
  });
});
