import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ProviderCard } from "@/components/settings/providers/provider-card";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ROUTES } from "@/config/routes";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";

const provider = {
  id: "provider",
  name: "Example",
  baseUrl: "https://example.com/v1",
  isEnabled: true,
} as AiProviderRow;

describe("Provider card", () => {
  it("links to the provider and invokes the appropriate local actions", async () => {
    const user = userEvent.setup();
    const actions = {
      onDelete: vi.fn(),
      onToggle: vi.fn(),
      onTest: vi.fn(),
      onSync: vi.fn(),
    };
    const { rerender } = render(
      <TooltipProvider>
        <ProviderCard provider={provider} isBusy={false} {...actions} />
      </TooltipProvider>,
    );
    expect(screen.getByRole("link", { name: "Edit Provider" })).toHaveAttribute(
      "href",
      ROUTES.SETTINGS.PROVIDERS.detail(provider.id),
    );
    await user.click(screen.getByRole("button", { name: "Sync Models" }));
    await user.click(screen.getByRole("switch", { name: "Toggle Example" }));
    await user.click(screen.getByRole("button", { name: "Provider actions" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Test Connection" }),
    );
    await user.click(screen.getByRole("button", { name: "Provider actions" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Delete Provider" }),
    );
    expect(actions.onSync).toHaveBeenCalledOnce();
    expect(actions.onToggle).toHaveBeenCalledExactlyOnceWith(false);
    expect(actions.onTest).toHaveBeenCalledOnce();
    expect(actions.onDelete).toHaveBeenCalledOnce();
    rerender(
      <TooltipProvider>
        <ProviderCard provider={provider} isBusy {...actions} />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "Sync Models" })).toBeDisabled();
    expect(
      screen.getByRole("switch", { name: "Toggle Example" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Provider actions" }),
    ).toBeDisabled();
  });
});
