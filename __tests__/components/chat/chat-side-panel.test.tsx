import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChatSidePanel } from "@/components/chat/chat-side-panel";

let capturedPanelProps: Record<string, unknown> = {};

vi.mock("@/components/chat/artifact-panel", () => ({
  ArtifactPanel: (props: Record<string, unknown>) => {
    capturedPanelProps = props;
    return <div data-testid="mock-artifact-panel" />;
  },
}));

vi.mock("@/components/chat/chat-files-panel", () => ({
  ChatFilesPanel: () => <div data-testid="mock-files-panel" />,
}));

vi.mock("@/components/chat/forks-panel", () => ({
  ForksPanel: () => <div data-testid="mock-forks-panel" />,
}));

vi.mock("@/components/chat/scratchpad-panel", () => ({
  ScratchpadPanel: () => <div data-testid="mock-scratchpad-panel" />,
}));

vi.mock("@/components/chat/message/subagent-trace-details", () => ({
  SubagentTraceDetails: () => <div data-testid="mock-subagent-panel" />,
}));

const baseProps = {
  isOpen: false,
  activeChatId: "chat-1",
  streamChatId: "chat-1",
  activeArtifact: null,
  onClose: vi.fn(),
  artifacts: [],
  currentIndex: -1,
  onNavigate: vi.fn(),
  onUpdate: vi.fn(),
  openTabs: [],
  activeTab: null,
  activeTabId: null,
  onSelectTab: vi.fn(),
  onCloseTab: vi.fn(),
  onOpenArtifactTab: vi.fn(),
  onOpenNewTab: vi.fn(),
  canOpenForks: true,
  forks: [],
  isForksLoading: false,
  forksError: null,
  onRetryForks: vi.fn(),
  onOpenForksTab: vi.fn(),
  onDuplicateChat: vi.fn(),
  isDuplicating: false,
  canOpenFiles: true,
  chatFiles: {
    images: [],
    documents: [],
    attachments: [],
    totalCount: 0,
  },
  onOpenFilesTab: vi.fn(),
  onDeleteChatFile: vi.fn(async () => {}),
  activeSubagentStep: null,
  onOpenScratchpadTab: vi.fn(async () => {}),
  onRefreshScratchpadFile: vi.fn(async () => {}),
};

describe("ChatSidePanel", () => {
  it("omits secondary panel JSX when closed", () => {
    render(<ChatSidePanel {...baseProps} isOpen={false} />);
    expect(screen.getByTestId("mock-artifact-panel")).toBeInTheDocument();
    expect(capturedPanelProps.filesPanel).toBeNull();
    expect(capturedPanelProps.scratchpadPanel).toBeNull();
    expect(capturedPanelProps.subagentPanel).toBeNull();
    expect(capturedPanelProps.forksPanel).toBeNull();
  });

  it("constructs only the active secondary panel JSX when open", () => {
    const { rerender } = render(
      <ChatSidePanel
        {...baseProps}
        isOpen={true}
        activeTab={{ id: "files", kind: "files" }}
        activeTabId="files"
      />,
    );
    expect(capturedPanelProps.filesPanel).not.toBeNull();
    expect(capturedPanelProps.forksPanel).toBeNull();
    expect(capturedPanelProps.scratchpadPanel).toBeNull();
    expect(capturedPanelProps.subagentPanel).toBeNull();

    rerender(
      <ChatSidePanel
        {...baseProps}
        isOpen={true}
        activeTab={{ id: "forks", kind: "forks" }}
        activeTabId="forks"
      />,
    );
    expect(capturedPanelProps.filesPanel).toBeNull();
    expect(capturedPanelProps.forksPanel).not.toBeNull();

    rerender(
      <ChatSidePanel
        {...baseProps}
        isOpen={true}
        activeTab={{
          id: "subagent:tc-1",
          kind: "subagent",
          toolCallId: "tc-1",
          label: "Researcher",
        }}
        activeTabId="subagent:tc-1"
      />,
    );
    expect(capturedPanelProps.forksPanel).toBeNull();
    expect(capturedPanelProps.subagentPanel).not.toBeNull();
  });
});
