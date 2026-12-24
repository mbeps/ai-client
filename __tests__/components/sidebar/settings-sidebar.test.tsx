let mockPathname = "/settings/app";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    signOut: vi.fn(),
  },
}));

vi.mock("@/lib/store/reset-client-state", () => ({
  resetClientState: vi.fn(),
}));

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsSidebar } from "@/components/sidebar/settings-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";

describe("SettingsSidebar", () => {
  beforeEach(() => {
    mockPathname = "/settings/app";
  });

  const renderSidebar = () =>
    render(
      <SidebarProvider>
        <SettingsSidebar />
      </SidebarProvider>,
    );

  it("highlights General on /settings/app", () => {
    mockPathname = "/settings/app";
    renderSidebar();

    expect(screen.getByRole("link", { name: "General" })).toHaveAttribute(
      "data-active",
      "true",
    );
    expect(screen.getByRole("link", { name: "Providers" })).toHaveAttribute(
      "data-active",
      "false",
    );
  });

  it("highlights Providers on /settings/providers and /settings/providers/prov-1", () => {
    mockPathname = "/settings/providers";
    const { rerender } = renderSidebar();

    expect(screen.getByRole("link", { name: "Providers" })).toHaveAttribute(
      "data-active",
      "true",
    );

    mockPathname = "/settings/providers/prov-1";
    rerender(
      <SidebarProvider>
        <SettingsSidebar />
      </SidebarProvider>,
    );

    expect(screen.getByRole("link", { name: "Providers" })).toHaveAttribute(
      "data-active",
      "true",
    );
  });

  it("highlights Providers on /settings/models/123 and /settings/models/new", () => {
    mockPathname = "/settings/models/123";
    const { rerender } = renderSidebar();

    expect(screen.getByRole("link", { name: "Providers" })).toHaveAttribute(
      "data-active",
      "true",
    );

    mockPathname = "/settings/models/new";
    rerender(
      <SidebarProvider>
        <SettingsSidebar />
      </SidebarProvider>,
    );

    expect(screen.getByRole("link", { name: "Providers" })).toHaveAttribute(
      "data-active",
      "true",
    );
  });

  it("highlights Dashboard on /settings/dashboard without highlighting General", () => {
    mockPathname = "/settings/dashboard";
    renderSidebar();

    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
      "data-active",
      "true",
    );
    expect(screen.getByRole("link", { name: "General" })).toHaveAttribute(
      "data-active",
      "false",
    );
  });

  it("highlights Connectors on /settings/connectors/c-1 without highlighting General or Providers", () => {
    mockPathname = "/settings/connectors/c-1";
    renderSidebar();

    expect(screen.getByRole("link", { name: "Connectors" })).toHaveAttribute(
      "data-active",
      "true",
    );
    expect(screen.getByRole("link", { name: "General" })).toHaveAttribute(
      "data-active",
      "false",
    );
    expect(screen.getByRole("link", { name: "Providers" })).toHaveAttribute(
      "data-active",
      "false",
    );
  });

  it("highlights Interactive UI on /settings/interactive-ui without highlighting Internal Tools or General", () => {
    mockPathname = "/settings/interactive-ui";
    renderSidebar();

    expect(
      screen.getByRole("link", { name: "Interactive UI" }),
    ).toHaveAttribute("data-active", "true");
    expect(
      screen.getByRole("link", { name: "Internal Tools" }),
    ).toHaveAttribute("data-active", "false");
    expect(screen.getByRole("link", { name: "General" })).toHaveAttribute(
      "data-active",
      "false",
    );
  });
});
