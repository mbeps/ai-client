import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AgentChatLoading from "@/app/(main)/agents/[id]/[chatId]/loading";
import ChatLoading from "@/app/(main)/chats/[id]/loading";
import ChatsLoading from "@/app/(main)/chats/loading";
import JobsLoading from "@/app/(main)/jobs/loading";
import MainLoading from "@/app/(main)/loading";
import ProjectChatLoading from "@/app/(main)/projects/[id]/[chatId]/loading";
import SearchLoading from "@/app/(main)/search/loading";
import WorkflowsLoading from "@/app/(main)/workflow-builder/loading";
import RootLoading from "@/app/loading";
import { LoadingSuspense } from "@/app/profile/_components/shared/loading-suspense";
import ProfileLoading from "@/app/profile/loading";
import SettingsLoading from "@/app/settings/loading";

describe("Route loading states", () => {
  it.each([
    ["root", RootLoading, "app-shell-skeleton"],
    ["main", MainLoading, "card-grid-skeleton"],
    ["agent chat", AgentChatLoading, "chat-page-skeleton"],
    ["chat", ChatLoading, "chat-page-skeleton"],
    ["chats", ChatsLoading, "card-grid-skeleton"],
    ["jobs", JobsLoading, "table-list-skeleton"],
    ["project chat", ProjectChatLoading, "chat-page-skeleton"],
    ["workflow builder", WorkflowsLoading, "card-grid-skeleton"],
    ["profile", ProfileLoading, "settings-page-skeleton"],
    ["settings", SettingsLoading, "settings-page-skeleton"],
  ] as const)("renders the expected skeleton for %s", (_, Loading, TestId) => {
    render(<Loading />);
    expect(screen.getByTestId(TestId)).toBeVisible();
  });

  it("renders placeholders for search controls and six results", () => {
    const { container } = render(<SearchLoading />);
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(
      13,
    );
  });

  it("shows the profile table fallback while its content is suspended", () => {
    const Pending = new Promise<never>(() => {});
    function PendingContent(): never {
      throw Pending;
    }

    render(
      <LoadingSuspense>
        <PendingContent />
      </LoadingSuspense>,
    );
    expect(screen.getByTestId("table-list-skeleton")).toBeVisible();
  });
});
