import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ResponsiveDetails } from "@/components/ui/responsive-details";
import { TooltipProvider } from "@/components/ui/tooltip";

const useIsMobile = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-is-mobile", () => ({ useIsMobile }));

describe("ResponsiveDetails", () => {
  beforeEach(() => useIsMobile.mockReturnValue(false));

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
        >
          <p>Modal body content</p>
        </ResponsiveDetails>
      </TooltipProvider>,
    );

    const button = screen.getByRole("button", { name: "Click Me" });
    await user.click(button);

    expect(await screen.findByText("Modal Title")).toBeInTheDocument();
    expect(screen.getByText("Modal body content")).toBeInTheDocument();
  });
  it.each([
    [false, "Desktop description"],
    [true, "Mobile description"],
    [true, undefined],
  ] as const)("opens accessible details on mobile=%s (%s)", async (mobile, description) => {
    useIsMobile.mockReturnValue(mobile);
    const user = userEvent.setup();
    render(
      <ResponsiveDetails trigger={<button type="button">Details</button>} title="More details" description={description}>
        <p>Panel body</p>
      </ResponsiveDetails>,
    );
    await user.click(screen.getByRole("button", { name: "Details" }));
    const dialog = await screen.findByRole("dialog", { name: "More details" });
    if (description) expect(dialog).toHaveAccessibleDescription(description);
    expect(screen.getByText("Panel body")).toBeInTheDocument();
    if (!mobile) {
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
  });
});

