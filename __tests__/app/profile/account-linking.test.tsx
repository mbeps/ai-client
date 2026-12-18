import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountLinking } from "@/app/profile/_components/account/account-linking";
import { ROUTES } from "@/config/routes";

const { LinkSocial, UnlinkAccount, Refresh } = vi.hoisted(() => ({
  LinkSocial: vi.fn(),
  UnlinkAccount: vi.fn(),
  Refresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: Refresh }),
  unstable_rethrow: vi.fn(),
}));
vi.mock("@/lib/auth/auth-client", () => ({
  authClient: { linkSocial: LinkSocial, unlinkAccount: UnlinkAccount },
}));

type LinkedAccount = Parameters<
  typeof AccountLinking
>[0]["currentAccounts"][number];

describe("Account linking", () => {
  const CreatedAt = new Date("2026-11-20T10:00:00Z");
  const LinkedGitHub: LinkedAccount = {
    id: "connection-1",
    userId: "user-1",
    accountId: "github-user",
    providerId: "github",
    createdAt: CreatedAt,
    updatedAt: CreatedAt,
    scopes: [],
  };

  beforeEach(() => vi.resetAllMocks());

  it("offers every supported provider and starts linking with the profile callback", async () => {
    LinkSocial.mockResolvedValueOnce({ error: null });
    render(<AccountLinking currentAccounts={[]} />);
    expect(screen.getByText("No linked accounts found")).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Link" })).toHaveLength(3);
    const Google = screen
      .getByText("Google")
      .closest<HTMLElement>('[data-slot="card"]');
    expect(Google).not.toBeNull();
    await userEvent.click(
      within(Google!).getByRole("button", { name: "Link" }),
    );

    expect(LinkSocial).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: ROUTES.PROFILE.path,
    });
    expect(UnlinkAccount).not.toHaveBeenCalled();
  });

  it("lists a legacy provider, hides duplicate link options, and unlinks the selected account", async () => {
    UnlinkAccount.mockImplementationOnce(async (_, Callbacks) => {
      Callbacks.onSuccess();
      return { error: null };
    });
    render(
      <AccountLinking
        currentAccounts={[
          LinkedGitHub,
          {
            ...LinkedGitHub,
            id: "connection-2",
            accountId: "legacy-user",
            providerId: "legacy",
          },
        ]}
      />,
    );
    expect(screen.getByText("legacy")).toBeVisible();
    expect(
      screen.getAllByText(`Linked on ${CreatedAt.toLocaleDateString()}`),
    ).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Link" })).toHaveLength(2);
    const GitHub = screen
      .getByText("GitHub")
      .closest<HTMLElement>('[data-slot="card"]');
    expect(GitHub).not.toBeNull();
    await userEvent.click(
      within(GitHub!).getByRole("button", { name: "Unlink" }),
    );

    expect(UnlinkAccount).toHaveBeenCalledWith(
      { accountId: "github-user" },
      expect.any(Object),
    );
    expect(Refresh).toHaveBeenCalledOnce();
    expect(LinkSocial).not.toHaveBeenCalled();
  });
});
