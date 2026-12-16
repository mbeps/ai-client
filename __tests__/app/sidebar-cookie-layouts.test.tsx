import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UI_CONFIG } from "@/config/ui";

const mockCookieGet = vi.fn();
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mockCookieGet,
  })),
}));

vi.mock("@/components/shared/authenticated-layout", () => ({
  AuthenticatedLayout: ({
    defaultSidebarOpen,
    children,
  }: {
    defaultSidebarOpen?: boolean;
    children: React.ReactNode;
  }) => (
    <div data-testid="auth-layout" data-default-open={String(defaultSidebarOpen)}>
      {children}
    </div>
  ),
}));

vi.mock("@/components/sidebar/app-sidebar", () => ({
  AppSidebar: () => null,
}));
vi.mock("@/components/shared/entity-options", () => ({
  EntityOptions: () => null,
}));
vi.mock("@/components/sidebar/settings-sidebar", () => ({
  SettingsSidebar: () => null,
}));
vi.mock("@/components/sidebar/profile-sidebar", () => ({
  ProfileSidebar: () => null,
}));
vi.mock("@/components/shared/page-container", () => ({
  PageContainer: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import MainLayout from "@/app/(main)/layout";
import ProfileLayout from "@/app/profile/layout";
import SettingsLayout from "@/app/settings/layout";

describe("RSC sidebar_state cookie layouts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reads sidebar_state cookie and passes defaultSidebarOpen=false when 'false', else true", async () => {
    mockCookieGet.mockImplementation((name: string) =>
      name === UI_CONFIG.SIDEBAR.COOKIE_NAME ? { value: "false" } : undefined,
    );

    const mainEl = await MainLayout({ children: <div>Main</div> });
    const { unmount } = render(mainEl);
    expect(screen.getByTestId("auth-layout")).toHaveAttribute("data-default-open", "false");
    unmount();

    mockCookieGet.mockReturnValue(undefined);
    const settingsEl = await SettingsLayout({ children: <div>Settings</div> });
    const { unmount: unmount2 } = render(settingsEl);
    expect(screen.getByTestId("auth-layout")).toHaveAttribute("data-default-open", "true");
    unmount2();

    mockCookieGet.mockReturnValue({ value: "false" });
    const profileEl = await ProfileLayout({ children: <div>Profile</div> });
    render(profileEl);
    expect(screen.getByTestId("auth-layout")).toHaveAttribute("data-default-open", "false");
  });
});
