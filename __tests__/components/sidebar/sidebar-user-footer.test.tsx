import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarUserFooter } from "@/components/sidebar/sidebar-user-footer";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ROUTES } from "@/config/routes";

let mockIsMobile = false;
const mockSetOpenMobile = vi.fn();

vi.mock("@/components/ui/sidebar", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui/sidebar")>();
  return {
    ...actual,
    useSidebar: () => {
      const ctx = actual.useSidebar();
      return mockIsMobile
        ? { ...ctx, isMobile: true, setOpenMobile: mockSetOpenMobile }
        : ctx;
    },
  };
});

const mockPush = vi.fn();
const mockReplace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
}));

const mockToastError = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

const mockSignOut = vi.fn().mockResolvedValue({ success: true });
const mockUseSession = vi.fn();
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: () => mockUseSession(),
    signOut: () => mockSignOut(),
  },
}));

const mockResetEntityState = vi.fn();
const mockResetChatState = vi.fn();
const mockResetClientState = vi.fn();
vi.mock("@/lib/store/use-app-store", () => ({
  useAppStore: {
    getState: () => ({
      resetEntityState: mockResetEntityState,
      resetChatState: mockResetChatState,
    }),
  },
}));
vi.mock("@/lib/store/reset-client-state", () => ({
  resetClientState: () => mockResetClientState(),
}));

const mockClearHydratedResources = vi.fn();
vi.mock("@/lib/store/hydrated-resources", () => ({
  hydratedResources: {
    clear: () => mockClearHydratedResources(),
  },
}));

const mockSetTheme = vi.fn();
const mockUseTheme = vi.fn(() => ({
  theme: "system",
  setTheme: mockSetTheme,
}));
vi.mock("next-themes", () => ({
  useTheme: () => mockUseTheme(),
}));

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

// Vitest runs afterEach hooks in reverse registration order ("stack"), so this
// hook fires BEFORE RTL's auto-cleanup (registered at import). Call cleanup()
// first ourselves: it is idempotent, so RTL's later auto-cleanup is a no-op,
// and the setTimeout(0) tick below then flushes timers queued by the unmount
// inside this finished test instead of leaking into the next one.
afterEach(async () => {
  cleanup();
  document.body.style.pointerEvents = "auto";
  vi.clearAllMocks();
  await new Promise((resolve) => setTimeout(resolve, 0));
});

describe("SidebarUserFooter", () => {
  beforeEach(() => {
    mockIsMobile = false;
    mockSetOpenMobile.mockClear();
    mockUseSession.mockReturnValue({
      data: {
        user: {
          id: "u-1",
          name: "John Doe",
          email: "john@example.com",
          image: "https://example.com/avatar.jpg",
        },
      },
    });
  });

  it("renders user name and email when session exists", () => {
    render(
      <SidebarProvider>
        <SidebarUserFooter />
      </SidebarProvider>,
    );

    expect(screen.getByText("John Doe")).toBeInTheDocument();
    expect(screen.getByText("john@example.com")).toBeInTheDocument();
  });

  it("renders fallback when user name is missing", () => {
    mockUseSession.mockReturnValue({
      data: {
        user: {
          id: "u-2",
          email: "noname@example.com",
        },
      },
    });

    render(
      <SidebarProvider>
        <SidebarUserFooter />
      </SidebarProvider>,
    );

    // Fallback letter "U" should be displayed in the avatar fallback
    expect(screen.getByText("U")).toBeInTheDocument();
    expect(screen.getByText("noname@example.com")).toBeInTheDocument();
  });

  it("renders fallback when session is null", () => {
    mockUseSession.mockReturnValue({
      data: null,
    });

    render(
      <SidebarProvider>
        <SidebarUserFooter />
      </SidebarProvider>,
    );

    expect(screen.getByText("U")).toBeInTheDocument();
  });

  it("opens dropdown and links to Profile and Settings", async () => {
    const user = userEvent.setup();

    render(
      <SidebarProvider>
        <SidebarUserFooter />
      </SidebarProvider>,
    );

    const trigger = screen.getByRole("button");
    await user.click(trigger);
    await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "true"), { timeout: 300 });

    const profileLink = await screen.findByRole("menuitem", { name: /profile/i });
    expect(profileLink).toBeInTheDocument();
    expect(profileLink).toHaveAttribute("href", ROUTES.PROFILE.path);

    const githubLink = await screen.findByRole("menuitem", { name: /github/i });
    expect(githubLink).toBeInTheDocument();
    expect(githubLink).toHaveAttribute("href", "https://github.com/mbeps/ai-client");
    expect(githubLink).toHaveAttribute("target", "_blank");
    expect(githubLink).toHaveAttribute("rel", "noopener noreferrer");

    const settingsLink = await screen.findByRole("menuitem", { name: /settings/i });
    expect(settingsLink).toBeInTheDocument();
    expect(settingsLink).toHaveAttribute("href", ROUTES.SETTINGS.path);

    const themeTrigger = await screen.findByRole("menuitem", { name: /theme/i });
    expect(themeTrigger).toBeInTheDocument();

    await user.click(profileLink);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("opens Theme submenu and switches between system, light, and dark", async () => {
    const user = userEvent.setup();

    render(
      <SidebarProvider>
        <SidebarUserFooter />
      </SidebarProvider>,
    );

    const trigger = screen.getByRole("button");
    await user.click(trigger);
    await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "true"), { timeout: 300 });

    const themeTrigger = await screen.findByRole("menuitem", { name: /theme/i });
    await user.click(themeTrigger);

    const systemOption = await screen.findByRole("menuitemradio", { name: /system/i });
    const lightOption = await screen.findByRole("menuitemradio", { name: /light/i });
    const darkOption = await screen.findByRole("menuitemradio", { name: /dark/i });

    expect(systemOption).toHaveAttribute("aria-checked", "true");
    expect(lightOption).toHaveAttribute("aria-checked", "false");
    expect(darkOption).toHaveAttribute("aria-checked", "false");

    fireEvent.click(darkOption);
    await waitFor(() => expect(mockSetTheme).toHaveBeenCalledWith("dark"));

    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: /theme/i }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: /light/i }));
    await waitFor(() => expect(mockSetTheme).toHaveBeenCalledWith("light"));

    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: /theme/i }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: /system/i }));
    await waitFor(() => expect(mockSetTheme).toHaveBeenCalledWith("system"));
  });

  it("signs out with router.replace and shows toast on error", async () => {
    const user = userEvent.setup();
    render(
      <SidebarProvider>
        <SidebarUserFooter />
      </SidebarProvider>,
    );

    await user.click(screen.getByRole("button"));
    const logoutItem = await screen.findByRole("menuitem", { name: /log out/i });
    await user.click(logoutItem);

    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(mockResetClientState).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith(ROUTES.AUTH.LOGIN.path);

    mockSignOut.mockRejectedValueOnce(new Error("network"));
    mockReplace.mockClear();
    await user.click(screen.getByRole("button"));
    const logoutItem2 = await screen.findByRole("menuitem", { name: /log out/i });
    await user.click(logoutItem2);

    expect(mockToastError).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("shows account links and the stored theme preference directly in the mobile panel", async () => {
    mockIsMobile = true;
    const user = userEvent.setup();

    render(
      <SidebarProvider>
        <SidebarUserFooter variant="panel" />
      </SidebarProvider>,
    );

    const profileLink = screen.getByRole("link", { name: "Profile" });
    const settingsLink = screen.getByRole("link", { name: "Settings" });
    expect(profileLink).toHaveAttribute("href", ROUTES.PROFILE.path);
    expect(settingsLink).toHaveAttribute("href", ROUTES.SETTINGS.path);
    expect(screen.getByRole("link", { name: "GitHub Repository" })).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("radio", { name: "System" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    expect(mockSetTheme).toHaveBeenCalledWith("dark");
    expect(mockSetOpenMobile).not.toHaveBeenCalled();

    fireEvent.click(profileLink);
    expect(mockSetOpenMobile).toHaveBeenCalledWith(false);

    mockSetOpenMobile.mockClear();
    fireEvent.click(settingsLink);
    expect(mockSetOpenMobile).toHaveBeenCalledWith(false);

    await user.click(screen.getByRole("button", { name: "Log out" }));
    expect(mockReplace).toHaveBeenCalledWith(ROUTES.AUTH.LOGIN.path);
  });
});
