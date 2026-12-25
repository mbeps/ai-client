import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRemoveShare = vi.hoisted(() => vi.fn());
const mockUseSession = vi.hoisted(() => vi.fn());
const mockToastSuccess = vi.hoisted(() => vi.fn());
const mockToastError = vi.hoisted(() => vi.fn());

vi.mock("@/actions/sharing/remove-share", () => ({
  removeShare: mockRemoveShare,
}));

vi.mock("@/lib/auth/auth-client", () => ({
  authClient: {
    useSession: mockUseSession,
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: mockToastSuccess,
    error: mockToastError,
  },
}));

import { ScopeFilterTabs } from "@/components/sharing/scope-filter-tabs";
import { SharedByBadge } from "@/components/sharing/shared-by-badge";
import { SharedResourceBanner } from "@/components/sharing/shared-resource-banner";

describe("Phase 2 sharing UI components", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseSession.mockReturnValue({ data: { user: { id: "user-2" } } });
  });

  describe("SharedByBadge", () => {
    it("renders nothing when access is absent or owner", () => {
      const { container: c1 } = render(<SharedByBadge />);
      expect(c1.firstChild).toBeNull();

      const { container: c2 } = render(
        <SharedByBadge
          access={{ role: "owner", ownerId: "user-1", ownerName: "Alex" }}
        />,
      );
      expect(c2.firstChild).toBeNull();
    });

    it("renders owner name and role label for shared items", () => {
      render(
        <SharedByBadge
          access={{ role: "editor", ownerId: "user-1", ownerName: "Alex" }}
        />,
      );
      expect(screen.getByText(/Shared by Alex · Editor/)).toBeInTheDocument();
    });
  });

  describe("SharedResourceBanner", () => {
    it("renders nothing for owner role", () => {
      const { container } = render(
        <SharedResourceBanner
          kind="project"
          id="proj-1"
          access={{ role: "owner", ownerId: "user-1", ownerName: "Alex" }}
        />,
      );
      expect(container.firstChild).toBeNull();
    });

    it("renders role-specific descriptions for viewer, user, and editor", () => {
      const { rerender } = render(
        <SharedResourceBanner
          kind="project"
          id="proj-1"
          access={{ role: "viewer", ownerId: "user-1", ownerName: "Alex" }}
        />,
      );
      expect(
        screen.getByText("You have read-only access to this resource."),
      ).toBeInTheDocument();

      rerender(
        <SharedResourceBanner
          kind="project"
          id="proj-1"
          access={{ role: "user", ownerId: "user-1", ownerName: "Alex" }}
        />,
      );
      expect(
        screen.getByText(
          "You can use this resource in your chats, but cannot modify its settings.",
        ),
      ).toBeInTheDocument();

      rerender(
        <SharedResourceBanner
          kind="project"
          id="proj-1"
          access={{ role: "editor", ownerId: "user-1", ownerName: "Alex" }}
        />,
      );
      expect(
        screen.getByText(
          "You can edit content and settings fields. Reference links, sharing, and deletion remain owner-only.",
        ),
      ).toBeInTheDocument();
    });

    it("calls removeShare and invokes onLeft on success", async () => {
      const onLeft = vi.fn();
      mockRemoveShare.mockResolvedValueOnce({ ok: true, value: null });
      render(
        <SharedResourceBanner
          kind="project"
          id="proj-1"
          access={{ role: "user", ownerId: "user-1", ownerName: "Alex" }}
          onLeft={onLeft}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: /Leave share/i }));
      await waitFor(() => {
        expect(mockRemoveShare).toHaveBeenCalledWith({
          kind: "project",
          id: "proj-1",
          granteeId: "user-2",
        });
        expect(onLeft).toHaveBeenCalledTimes(1);
        expect(mockToastSuccess).toHaveBeenCalledWith("Left shared resource");
      });
    });

    it("shows error toast when removeShare fails", async () => {
      mockRemoveShare.mockResolvedValueOnce({
        ok: false,
        error: { code: "FORBIDDEN", message: "Forbidden" },
      });
      render(
        <SharedResourceBanner
          kind="knowledgebase"
          id="kb-1"
          access={{ role: "viewer", ownerId: "user-1", ownerName: "Alex" }}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: /Leave share/i }));
      await waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith("Forbidden");
      });
    });
  });

  describe("ScopeFilterTabs", () => {
    it("renders all, mine, and shared tabs and forwards selection changes", () => {
      const onValueChange = vi.fn();
      render(<ScopeFilterTabs value="all" onValueChange={onValueChange} />);

      expect(screen.getByRole("tab", { name: "All" })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "Mine" })).toBeInTheDocument();
      expect(
        screen.getByRole("tab", { name: "Shared with me" }),
      ).toBeInTheDocument();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Shared with me" }));
      fireEvent.click(screen.getByRole("tab", { name: "Shared with me" }));
      expect(onValueChange).toHaveBeenCalledWith("shared");
    });
  });
});
