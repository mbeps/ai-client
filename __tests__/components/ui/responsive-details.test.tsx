import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResponsiveDetails } from "@/components/ui/responsive-details";
import { TooltipProvider } from "@/components/ui/tooltip";

const Mobile = vi.hoisted(() => vi.fn(() => false));
vi.mock("@/hooks/use-is-mobile", () => ({ useIsMobile: Mobile }));

afterEach(() => Mobile.mockReturnValue(false));

describe("ResponsiveDetails", () => {
  it.each([undefined, "Settings for this session"] )(
    "shows a mobile drawer with the provided description (%s)",
    async (Description) => {
      Mobile.mockReturnValue(true);
      render(
        <ResponsiveDetails
          trigger={<button type="button">Open details</button>}
          title="Session details"
          description={Description}
        >
          <p>Session content</p>
        </ResponsiveDetails>,
      );
      await userEvent.click(screen.getByRole("button", { name: "Open details" }));
      const Drawer = await screen.findByRole("dialog", { name: "Session details" });
      expect(Drawer).toHaveAttribute("data-slot", "drawer-content");
      expect(Drawer).toHaveAccessibleDescription(Description ?? "");
      expect(screen.getByText("Session content")).toBeVisible();
    },
  );

  it("renders trigger element without error", () => {
    render(
      <TooltipProvider>
        <ResponsiveDetails
          trigger={<button type="button">Open Details</button>}
          title="Details Dialog"
        >
          <p>Details Content</p>
        </ResponsiveDetails>
      </TooltipProvider>,
    );

    expect(screen.getByRole("button", { name: "Open Details" })).toBeInTheDocument();
  });

  it("renders with tooltip without throwing", () => {
    render(
      <TooltipProvider>
        <ResponsiveDetails
          trigger={<button type="button">Pill Trigger</button>}
          tooltip="Session context tooltip"
          title="Session Info"
        >
          <p>Session Body</p>
        </ResponsiveDetails>
      </TooltipProvider>,
    );

    const button = screen.getByRole("button", { name: "Pill Trigger" });
    expect(button).toBeInTheDocument();
  });

  it("opens dialog on click", async () => {
    const user = userEvent.setup();

    render(
      <TooltipProvider>
        <ResponsiveDetails
          trigger={<button type="button">Click Me</button>}
          tooltip="Click tooltip"
          title="Modal Title"
          description="Desktop details"
        >
          <p>Modal body content</p>
        </ResponsiveDetails>
      </TooltipProvider>,
    );

    const button = screen.getByRole("button", { name: "Click Me" });
    await user.click(button);

    expect(await screen.findByRole("dialog", { name: "Modal Title" })).toHaveAccessibleDescription("Desktop details");
    expect(screen.getByText("Modal body content")).toBeInTheDocument();
  });
});

