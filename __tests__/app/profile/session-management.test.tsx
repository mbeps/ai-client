import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Session } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SessionManagement } from "@/app/profile/_components/session/session-management";

const { RevokeOne, RevokeOthers, Refresh } = vi.hoisted(() => ({
  RevokeOne: vi.fn(),
  RevokeOthers: vi.fn(),
  Refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: Refresh }),
  unstable_rethrow: vi.fn(),
}));
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: { revokeSession: RevokeOne, revokeOtherSessions: RevokeOthers },
}));

const SessionDates = {
  userId: "user-id",
  createdAt: new Date("2026-11-15T11:00:00Z"),
  updatedAt: new Date("2026-11-16T11:00:00Z"),
  expiresAt: new Date("2026-11-22T11:00:00Z"),
  ipAddress: "127.0.0.1",
};

describe("Session management", () => {
  beforeEach(() => vi.resetAllMocks());

  it("shows the empty state when no sessions are returned", () => {
    render(<SessionManagement sessions={[]} currentSessionToken="current" />);
    expect(screen.getByText("No other active sessions")).toBeVisible();
    expect(screen.queryByText("Current Session")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Revoke Other Sessions" }),
    ).not.toBeInTheDocument();
  });

  it("distinguishes the current session and refreshes after revoking all other devices", async () => {
    RevokeOthers.mockImplementationOnce(async (_, Callbacks) => {
      Callbacks.onSuccess();
      return { error: null };
    });
    render(
      <SessionManagement
        sessions={[
          { ...SessionDates, id: "one", token: "current", userAgent: null },
          {
            ...SessionDates,
            id: "two",
            token: "other",
            userAgent: "unrecognized",
          },
        ]}
        currentSessionToken="current"
      />,
    );
    expect(screen.getByText("Current Session")).toBeVisible();
    expect(screen.getAllByText("Unknown Device")).toHaveLength(2);
    await userEvent.click(
      screen.getByRole("button", { name: "Revoke Other Sessions" }),
    );

    expect(RevokeOthers).toHaveBeenCalledWith(undefined, expect.any(Object));
    expect(RevokeOne).not.toHaveBeenCalled();
    expect(Refresh).toHaveBeenCalledOnce();
  });

  it("shows available browser and OS labels and revokes only the clicked session", async () => {
    RevokeOne.mockImplementationOnce(async (_, Callbacks) => {
      Callbacks.onSuccess();
      return { error: null };
    });
    const Sessions: Session[] = [
      {
        ...SessionDates,
        id: "one",
        token: "current",
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      },
      {
        ...SessionDates,
        id: "two",
        token: "other",
        userAgent: "Chrome/120.0.0.0",
      },
      {
        ...SessionDates,
        id: "three",
        token: "mobile",
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      },
    ];
    render(
      <SessionManagement sessions={Sessions} currentSessionToken="current" />,
    );

    expect(screen.getByText("Windows")).toBeVisible();
    expect(screen.getByText(/Safari, iOS/)).toBeVisible();
    const ChromeCard = screen
      .getByText("Chrome")
      .closest<HTMLElement>('[data-slot="card"]');
    expect(ChromeCard).not.toBeNull();
    await userEvent.click(within(ChromeCard!).getByRole("button"));

    expect(RevokeOne).toHaveBeenCalledWith(
      { token: "other" },
      expect.any(Object),
    );
    expect(RevokeOthers).not.toHaveBeenCalled();
    expect(Refresh).toHaveBeenCalledOnce();
  });
});
