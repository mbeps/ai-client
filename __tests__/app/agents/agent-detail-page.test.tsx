import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockNotFound, mockUseParams } = vi.hoisted(() => ({
  mockNotFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  mockUseParams: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: mockNotFound,
  useParams: mockUseParams,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("nuqs", () => ({
  parseAsString: {
    withDefault: () => ({ withOptions: () => ({}) }),
  },
  useQueryState: () => ["chats", vi.fn()],
}));

vi.mock("@/hooks/use-resource-hydration", () => ({
  useResourceHydration: () => ({ isLoading: false }),
}));

vi.mock("@/hooks/chat/use-create-chat", () => ({
  useCreateChat: () => vi.fn(),
}));

vi.mock("@/components/agent/agent-config-tabs", () => ({
  AgentConfigTabPanels: () => <div />,
  AgentConfigTabTriggers: () => <div />,
}));

import AgentDetailPage from "@/app/(main)/agents/[id]/page";

describe("AgentDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls notFound on malformed percent-encoded id", () => {
    mockUseParams.mockReturnValue({ id: "%E0%A4%A" });
    expect(() => render(<AgentDetailPage />)).toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("calls notFound when id is 'new'", () => {
    mockUseParams.mockReturnValue({ id: "new" });
    expect(() => render(<AgentDetailPage />)).toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });
});
