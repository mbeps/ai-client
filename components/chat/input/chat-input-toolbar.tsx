import {
  ArrowRight,
  Bot,
  Plus,
  Save,
  ShieldCheck,
  ShieldOff,
  Square,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AttachmentsMenu } from "@/components/chat/attachments-menu";
import { ContextUsagePill } from "@/components/chat/context-usage-pill";
import {
  ReasoningEffortSelector,
  ReasoningEffortSlider,
  supportsReasoningEffort,
} from "@/components/chat/input/reasoning-effort-selector";
import { ModelSelector } from "@/components/shared/model-selector";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { parseInternalToolApprovals } from "@/config/tool-approval";
import type { MentionPromptItem } from "@/hooks/chat/use-mention-commands";
import type { UserModelOption } from "@/hooks/use-user-models";
import {
  formatActiveCanvasSection,
  formatProjectMemoriesSection,
  formatUserMemoriesSection,
} from "@/lib/chat/build-system-prompt";
import { estimateTokens } from "@/lib/chat/estimate-tokens";
import { extractThreadCanvasArtifacts } from "@/lib/chat/extract-canvas-artifacts";
import { resolveActiveContextToolNames } from "@/lib/chat/resolve-active-context-tools";
import { useAppStore } from "@/lib/store/use-app-store";
import { MEMORY_RETRIEVAL_LIMIT } from "@/schemas/memory/memory";
import type { ReasoningEffort } from "@/schemas/providers/provider-registry";
import type { Attachment } from "@/types/attachment/attachment";
import type { Knowledgebase } from "@/types/knowledgebase/knowledgebase";
import type { DiscoveredPrompt } from "@/types/mcp/discovered-prompt";
import type { McpServer } from "@/types/mcp/mcp-server";
import type { PublicMcpServer } from "@/types/mcp/public-mcp-server";
import type { Message } from "@/types/message/message";
import type { Prompt } from "@/types/prompt/prompt";
import type { Skill } from "@/types/skill/skill";
import type { ApprovalMode } from "@/types/tool/approval";

/**
 * Represents chat input attachments trigger props.
 *
 * @author Maruf Bepary
 */
interface ChatInputAttachmentsTriggerProps {
  isMobile: boolean;
  hasNoModels: boolean;
  children: React.ReactNode;
}

/**
 * Renders the chat input attachments trigger component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function ChatInputAttachmentsTrigger({
  isMobile,
  hasNoModels,
  children,
}: ChatInputAttachmentsTriggerProps) {
  if (isMobile) {
    return (
      <Drawer>
        <Tooltip>
          <TooltipTrigger asChild>
            <DrawerTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 rounded-full"
                disabled={hasNoModels}
                aria-label="Attach files, tools & more"
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </DrawerTrigger>
          </TooltipTrigger>
          <TooltipContent>Attach files, tools & more</TooltipContent>
        </Tooltip>
        <DrawerContent>{children}</DrawerContent>
      </Drawer>
    );
  }

  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 rounded-full"
              disabled={hasNoModels}
              aria-label="Attach files, tools & more"
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Attach files, tools & more</TooltipContent>
      </Tooltip>
      <PopoverContent side="top" align="start" className="w-56 p-1">
        {children}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Renders the subagents badge button component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function SubagentsBadgeButton({ onOpen }: { onOpen: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onOpen}
          className="group flex h-7 cursor-pointer items-center gap-0 space-x-1 rounded-full border border-purple-500/30 bg-purple-500/10 px-1.5 text-xs font-medium text-purple-700 transition-all duration-300 hover:bg-purple-500/20 dark:text-purple-300"
          aria-label="Manage subagents"
        >
          <Bot className="h-3.5 w-3.5 shrink-0" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">Manage subagents</TooltipContent>
    </Tooltip>
  );
}

/**
 * Renders the send stop button component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function SendStopButton({
  isLoading,
  onStop,
  onSend,
  submitLabel,
  isSendDisabled,
}: {
  isLoading?: boolean;
  onStop?: () => void;
  onSend: () => void;
  submitLabel?: string;
  isSendDisabled: boolean;
}) {
  if (isLoading) {
    return (
      <Button
        type="button"
        size="icon"
        variant="destructive"
        className="h-7 w-7 rounded-full"
        aria-label="Stop generation"
        onClick={onStop}
      >
        <Square className="h-3 w-3 fill-current" />
      </Button>
    );
  }

  return (
    <Button
      type="button"
      size="icon"
      className="h-7 w-7 rounded-full"
      onClick={onSend}
      aria-label={submitLabel || "Send message"}
      disabled={isSendDisabled}
    >
      {submitLabel === "Save" || submitLabel === "Save & Submit" ? (
        <Save className="h-3.5 w-3.5" />
      ) : (
        <ArrowRight className="ml-0.5 h-3.5 w-3.5" />
      )}
    </Button>
  );
}

/**
 * Renders the cancel button component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function CancelButton({ onCancel }: { onCancel: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={onCancel}
      className="h-7 w-7 rounded-full"
      aria-label="Cancel"
    >
      <X className="h-3.5 w-3.5" />
    </Button>
  );
}

/**
 * Per-chat tool approval mode toggle button (`"ask"` vs `"auto"`).
 */
function ApprovalModeToggleButton({
  mode,
  onToggle,
  disabled,
}: {
  mode: ApprovalMode;
  onToggle: () => void;
  disabled: boolean;
}) {
  const isAuto = mode === "auto";
  const tooltipText = isAuto
    ? "Auto-approving all tool calls (click to require approval)"
    : "Require approval for tool calls (click to allow all)";

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onToggle}
          disabled={disabled}
          aria-label={`Tool approval mode: ${mode}`}
          aria-pressed={isAuto}
          className={
            isAuto
              ? "h-7 w-7 rounded-full border border-amber-500/40 bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300"
              : "text-muted-foreground hover:text-foreground h-7 w-7 rounded-full"
          }
        >
          {isAuto ? (
            <ShieldOff className="h-3.5 w-3.5" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5" />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{tooltipText}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Represents chat input action buttons props.
 *
 * @author Maruf Bepary
 */
interface ChatInputActionButtonsProps {
  subagentsEnabled: boolean;
  onOpenSubagents: () => void;
  thread: Message[];
  selectedModelObj:
    | UserModelOption
    | {
        contextWindow?: number | null;
        supportsReasoningEffort?: boolean;
        reasoningEffortFormat?: string | null;
        capTools?: boolean | null;
        capReasoning?: boolean | null;
      }
    | null
    | undefined;
  input: string;
  attachments: Attachment[];
  systemPrompt?: string;
  activeToolNames: string[];
  selectedServerCount: number;
  selectedSkillTokens: number;
  availableSkillCount: number;
  memoryTokens?: number;
  activeCanvasTokens?: number;
  onCompact?: () => void;
  isCompacting?: boolean;
  canCompact?: boolean;
  onCancel?: () => void;
  hasNoModels: boolean;
  isLoading?: boolean;
  onStop?: () => void;
  onSend: () => void;
  submitLabel?: string;
  isSendDisabled: boolean;
  approvalMode?: ApprovalMode;
  onToggleApprovalMode?: () => void;
  minimalMode?: boolean;
}

/**
 * Renders the chat input action buttons component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function ChatInputActionButtons(props: ChatInputActionButtonsProps) {
  return (
    <div className="flex items-center gap-1.5 max-md:ml-auto max-md:max-w-full max-md:flex-wrap max-md:justify-end">
      {!props.minimalMode && props.subagentsEnabled && (
        <SubagentsBadgeButton onOpen={props.onOpenSubagents} />
      )}
      <ContextUsagePill
        thread={props.thread}
        selectedModel={
          (props.selectedModelObj as UserModelOption | null) ?? undefined
        }
        input={props.input}
        draftAttachments={props.attachments}
        systemPrompt={props.systemPrompt}
        toolNames={props.activeToolNames}
        mcpServerCount={props.selectedServerCount}
        selectedSkillTokens={props.selectedSkillTokens}
        availableSkillCount={props.availableSkillCount}
        memoryTokens={props.memoryTokens}
        activeCanvasTokens={props.activeCanvasTokens}
        onCompact={props.onCompact}
        isCompacting={props.isCompacting}
        canCompact={props.canCompact}
      />
      {props.onCancel && <CancelButton onCancel={props.onCancel} />}
      {props.onToggleApprovalMode && (
        <ApprovalModeToggleButton
          mode={props.approvalMode ?? "ask"}
          onToggle={props.onToggleApprovalMode}
          disabled={props.hasNoModels}
        />
      )}
      <SendStopButton
        isLoading={props.isLoading}
        onStop={props.onStop}
        onSend={props.onSend}
        submitLabel={props.submitLabel}
        isSendDisabled={props.isSendDisabled}
      />
    </div>
  );
}

/**
 * Represents chat input toolbar props.
 *
 * @author Maruf Bepary
 */
export interface ChatInputToolbarProps {
  isMobile: boolean;
  hasNoModels: boolean;
  servers?: (McpServer | PublicMcpServer)[];
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  selectedServerIds: Set<string>;
  selectedTools: Set<string>;
  toggleTool: (serverId: string, toolName: string) => void;
  handleBulkSelect: (
    serverId: string,
    toolNames: string[],
    select: boolean,
  ) => void;
  knowledgebases: Knowledgebase[];
  selectedKbs: Set<string>;
  handleToggleKb: (id: string) => void;
  skills: Skill[];
  selectedSkills: Set<string>;
  handleToggleSkill: (id: string) => void;
  prompts: Prompt[];
  mcpPrompts: DiscoveredPrompt[];
  selectedPromptIds: Set<string>;
  handleTogglePrompt: (prompt: MentionPromptItem) => void;
  handleClearPrompts: () => void;
  supportsVision: boolean;
  supportsTools: boolean;
  excludedInternalToolIds?: readonly string[];
  subagentsEnabled: boolean;
  handleOpenSubagents: () => void;
  modelId: string;
  setModelId: (id: string) => void;
  thread: Message[];
  selectedModelObj:
    | UserModelOption
    | {
        contextWindow?: number | null;
        supportsReasoningEffort?: boolean;
        reasoningEffortFormat?: string | null;
        capTools?: boolean | null;
        capReasoning?: boolean | null;
      }
    | null
    | undefined;
  input: string;
  attachments: Attachment[];
  systemPrompt?: string;
  selectedSkillTokens: number;
  availableSkillCount: number;
  memoryTokens?: number;
  activeCanvasTokens?: number;
  projectId?: string | null;
  onCompact?: () => void;
  isCompacting?: boolean;
  canCompact?: boolean;
  onCancel?: () => void;
  isLoading?: boolean;
  onStop?: () => void;
  onSend: () => void;
  submitLabel?: string;
  isSendDisabled: boolean;
  reasoningEffort?: ReasoningEffort;
  onReasoningEffortChange?: (effort: ReasoningEffort) => void;
  approvalMode?: ApprovalMode;
  onToggleApprovalMode?: () => void;
  minimalMode?: boolean;
}

/**
 * Renders the chat input toolbar component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
export function ChatInputToolbar(props: ChatInputToolbarProps) {
  const rawInternalToolApprovals = useAppStore(
    (s) => s.userSettings?.internalToolApprovals,
  );
  const memories = useAppStore((s) => s.memories);
  const projects = useAppStore((s) => s.projects);
  const memoryEnabled = useAppStore(
    (s) => s.userSettings?.memoryEnabled ?? true,
  );
  const activeProject = useMemo(
    () =>
      props.projectId
        ? projects?.find((p) => p.id === props.projectId)
        : undefined,
    [props.projectId, projects],
  );
  const isProjectMemoryEnabled = activeProject?.memoryEnabled ?? true;
  const isProjectAutoSaveMemoryEnabled = activeProject?.autoSaveMemory ?? true;
  const canSaveMemory =
    memoryEnabled && isProjectMemoryEnabled && isProjectAutoSaveMemoryEnabled;
  const computedMemoryTokens = useMemo(() => {
    if (props.memoryTokens !== undefined) return props.memoryTokens;
    if (
      props.minimalMode ||
      !memoryEnabled ||
      !isProjectMemoryEnabled ||
      !memories?.length
    )
      return 0;

    const globalContents = memories
      .filter((m) => !m.projectId)
      .slice(0, MEMORY_RETRIEVAL_LIMIT)
      .map((m) => m.content);
    const projectContents = props.projectId
      ? memories
          .filter((m) => m.projectId === props.projectId)
          .slice(0, MEMORY_RETRIEVAL_LIMIT)
          .map((m) => m.content)
      : [];

    const hasProjectContents = projectContents.length > 0;
    const isInProject = Boolean(props.projectId);
    const sections: string[] = [];
    if (globalContents.length > 0) {
      sections.push(
        formatUserMemoriesSection(
          globalContents,
          canSaveMemory && !hasProjectContents,
          isInProject,
        ),
      );
    }
    if (hasProjectContents) {
      sections.push(
        formatProjectMemoriesSection(projectContents, canSaveMemory),
      );
    }
    return sections.length > 0
      ? estimateTokens(sections.join("\n\n---\n\n"))
      : 0;
  }, [
    props.memoryTokens,
    props.minimalMode,
    props.projectId,
    memoryEnabled,
    isProjectMemoryEnabled,
    canSaveMemory,
    memories,
  ]);
  const computedActiveCanvasTokens = useMemo(() => {
    if (props.activeCanvasTokens !== undefined) {
      return props.activeCanvasTokens;
    }
    if (props.minimalMode || props.thread.length === 0) return 0;
    const artifacts = extractThreadCanvasArtifacts(props.thread);
    if (artifacts.length === 0) return 0;
    return estimateTokens(formatActiveCanvasSection(artifacts));
  }, [props.activeCanvasTokens, props.minimalMode, props.thread]);
  const internalToolOverrides = useMemo(
    () => parseInternalToolApprovals(rawInternalToolApprovals),
    [rawInternalToolApprovals],
  );
  const rawActiveToolNames = useMemo(
    () =>
      resolveActiveContextToolNames({
        selectedTools: props.selectedTools,
        supportsTools: props.supportsTools,
        internalToolOverrides,
        canSaveMemory,
      }),
    [
      props.selectedTools,
      props.supportsTools,
      internalToolOverrides,
      canSaveMemory,
    ],
  );
  const activeToolNames = useMemo(
    () =>
      props.excludedInternalToolIds?.length
        ? rawActiveToolNames.filter(
            (name) => !props.excludedInternalToolIds?.includes(name),
          )
        : rawActiveToolNames,
    [rawActiveToolNames, props.excludedInternalToolIds],
  );
  const selectedServerCount = props.supportsTools
    ? props.selectedServerIds.size
    : 0;
  const canConfigureReasoning = Boolean(
    props.selectedModelObj?.capReasoning &&
      supportsReasoningEffort(props.selectedModelObj),
  );
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [isNarrow, setIsNarrow] = useState(false);

  useEffect(() => {
    const el = toolbarRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === "number") {
        setIsNarrow(width < 420);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={toolbarRef}
      className="flex items-center justify-between pt-1 max-md:flex-wrap max-md:gap-1.5"
    >
      <div className="flex items-center gap-1.5 max-md:min-w-0 max-md:flex-[1_1_7rem] max-md:[&>[data-slot=button]]:shrink-0">
        {!props.minimalMode && (
          <ChatInputAttachmentsTrigger
            isMobile={props.isMobile}
            hasNoModels={props.hasNoModels}
          >
            <AttachmentsMenu
              servers={props.servers}
              fileInputRef={props.fileInputRef}
              selectedTools={props.selectedTools}
              onToggleTool={props.toggleTool}
              onBulkSelect={props.handleBulkSelect}
              knowledgebases={props.knowledgebases}
              selectedKbs={props.selectedKbs}
              onToggleKb={props.handleToggleKb}
              skills={props.skills}
              selectedSkills={props.selectedSkills}
              onToggleSkill={props.handleToggleSkill}
              prompts={props.prompts}
              mcpPrompts={props.mcpPrompts}
              selectedPromptIds={props.selectedPromptIds}
              onTogglePrompt={props.handleTogglePrompt}
              onClearPrompts={props.handleClearPrompts}
              supportsTools={props.supportsTools}
              excludedInternalToolIds={props.excludedInternalToolIds}
              onOpenSubagents={props.handleOpenSubagents}
            />
          </ChatInputAttachmentsTrigger>
        )}

        <ModelSelector
          value={props.modelId}
          onValueChange={props.setModelId}
          footer={
            isNarrow &&
            canConfigureReasoning &&
            props.reasoningEffort &&
            props.onReasoningEffortChange ? (
              <ReasoningEffortSlider
                value={props.reasoningEffort}
                onChange={props.onReasoningEffortChange}
                disabled={props.hasNoModels || props.isLoading}
              />
            ) : undefined
          }
        />

        {!isNarrow &&
          canConfigureReasoning &&
          props.reasoningEffort &&
          props.onReasoningEffortChange && (
            <ReasoningEffortSelector
              value={props.reasoningEffort}
              onChange={props.onReasoningEffortChange}
              disabled={props.hasNoModels || props.isLoading}
            />
          )}
      </div>

      <ChatInputActionButtons
        subagentsEnabled={props.subagentsEnabled}
        onOpenSubagents={props.handleOpenSubagents}
        thread={props.thread}
        selectedModelObj={props.selectedModelObj}
        input={props.input}
        attachments={props.attachments}
        systemPrompt={props.systemPrompt}
        activeToolNames={activeToolNames}
        selectedServerCount={selectedServerCount}
        selectedSkillTokens={props.selectedSkillTokens}
        availableSkillCount={props.availableSkillCount}
        memoryTokens={computedMemoryTokens}
        activeCanvasTokens={computedActiveCanvasTokens}
        onCompact={props.onCompact}
        isCompacting={props.isCompacting}
        canCompact={props.canCompact}
        onCancel={props.onCancel}
        hasNoModels={props.hasNoModels}
        isLoading={props.isLoading}
        onStop={props.onStop}
        onSend={props.onSend}
        submitLabel={props.submitLabel}
        isSendDisabled={props.isSendDisabled}
        approvalMode={props.approvalMode}
        onToggleApprovalMode={props.onToggleApprovalMode}
        minimalMode={props.minimalMode}
      />
    </div>
  );
}
