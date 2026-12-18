import { render, screen } from "@testing-library/react";
import { headers } from "next/headers";
import { expect, it, vi } from "vitest";
import { LinkedAccountsTab } from "@/app/profile/_components/account/linked-accounts-tab";

const ListAccounts = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/lib/auth/auth", () => ({
  auth: { api: { listUserAccounts: ListAccounts } },
}));
vi.mock("@/app/profile/_components/account/account-linking", () => ({
  AccountLinking: ({
    currentAccounts,
  }: {
    currentAccounts: { providerId: string }[];
  }) => (
    <div>{currentAccounts.map(({ providerId }) => providerId).join(", ")}</div>
  ),
}));

it("loads linked social accounts without exposing the credential account to the linking view", async () => {
  const RequestHeaders = new Headers();
  vi.mocked(headers).mockResolvedValueOnce(RequestHeaders);
  ListAccounts.mockResolvedValueOnce([
    { providerId: "credential" },
    { providerId: "github" },
    { providerId: "google" },
  ]);

  render(await LinkedAccountsTab());
  expect(ListAccounts).toHaveBeenCalledWith({ headers: RequestHeaders });
  expect(screen.getByText("github, google")).toBeVisible();
  expect(screen.queryByText(/credential/)).not.toBeInTheDocument();
});
