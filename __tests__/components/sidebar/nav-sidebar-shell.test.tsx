import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Settings } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const pushMock = vi.fn();
const replaceMock = vi.fn();
const signOutMock = vi.fn().mockResolvedValue({});
const resetClientStateMock = vi.fn();
const toastErrorMock = vi.fn();
const useSession = vi.hoisted(() => vi.fn());
const setOpenMobileMock = vi.fn();

let mockIsMobile = false;
let mockOpenMobile = false;

vi.mock("@/components/ui/sidebar", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/components/ui/sidebar")>();
  return {
    ...actual,
    useSidebar: () => ({
      ...actual.useSidebar(),
      isMobile: mockIsMobile,
      openMobile: mockOpenMobile,
      setOpenMobile: setOpenMobileMock,
    }),
  };
});

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => toastErrorMock(...args),
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  usePathname: () => "/settings/app",
}));

vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    signOut: () => signOutMock(),
    useSession,
  },
}));

vi.mock("@/lib/store/reset-client-state", () => ({
  resetClientState: () => resetClientStateMock(),
}));

import { NavSidebarShell } from "@/components/sidebar/nav-sidebar-shell";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ProfileSidebar } from "@/components/sidebar/profile-sidebar";

describe("NavSidebarShell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsMobile = false;
    mockOpenMobile = false;
  });

  it("renders header, navigation items, and signs out on Log out click", async () => {
    const user = userEvent.setup();
    render(
      <SidebarProvider>
        <NavSidebarShell
          navigation={[
            { name: "General", href: "/settings/app", icon: Settings },
          ]}
          headerContent={<div>Settings Header</div>}
        />
      </SidebarProvider>,
    );

    expect(screen.getByText("Settings Header")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to Home/i })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.getByRole("link", { name: /General/i })).toHaveAttribute(
      "href",
      "/settings/app",
    );

    await user.click(screen.getByRole("button", { name: /Log out/i }));
    expect(signOutMock).toHaveBeenCalledTimes(1);
    expect(resetClientStateMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith("/auth/login");
  });

  it("shows error toast and does not redirect when signOut fails", async () => {
    signOutMock.mockRejectedValueOnce(new Error("network"));
    const user = userEvent.setup();
    render(
      <SidebarProvider>
        <NavSidebarShell
          navigation={[
            { name: "General", href: "/settings/app", icon: Settings },
          ]}
          headerContent={<div>Settings Header</div>}
        />
      </SidebarProvider>,
    );

    await user.click(screen.getByRole("button", { name: /Log out/i }));
    expect(toastErrorMock).toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it.each([
    [null, "U"],
    [{ user: { name: "Pat", email: "pat@example.test", image: "/avatar.png" } }, "P"],
  ] as const)("shows profile navigation and an avatar fallback (%j)", (data, initial) => {
    useSession.mockReturnValue({ data });
    render(<SidebarProvider><ProfileSidebar /></SidebarProvider>);
    expect(screen.getByText(initial)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Linked Accounts" })).toHaveAttribute("href", "/profile/accounts");
    expect(screen.getByRole("link", { name: "Danger Zone" })).toHaveAttribute("href", "/profile/danger");
    if (data) expect(screen.getByText(data.user.email)).toBeInTheDocument();
  });

  it("renders a drawer on mobile and closes it when a navigation link is clicked", async () => {
    mockIsMobile = true;
    mockOpenMobile = true;
    const user = userEvent.setup();

    render(
      <SidebarProvider>
        <NavSidebarShell
          navigation={[
            { name: "General", href: "/settings/app", icon: Settings },
          ]}
          headerContent={<div>Settings Header</div>}
        />
      </SidebarProvider>,
    );

    expect(screen.getByRole("dialog", { name: "Navigation" })).toBeVisible();
    await user.click(screen.getByRole("link", { name: /General/i }));
    expect(setOpenMobileMock).toHaveBeenCalledWith(false);
  });

  it("does not throw when clicking Back to Home on desktop", async () => {
    const user = userEvent.setup();

    render(
      <SidebarProvider>
        <NavSidebarShell
          navigation={[
            { name: "General", href: "/settings/app", icon: Settings },
          ]}
          headerContent={<div>Settings Header</div>}
        />
      </SidebarProvider>,
    );

    await user.click(screen.getByRole("link", { name: /Back to Home/i }));
    expect(setOpenMobileMock).not.toHaveBeenCalled();
  });
});
