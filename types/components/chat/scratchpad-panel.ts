import type { ScratchpadFile } from "@/types/actions/subagents/get-scratchpad";

/** Props for the panel displaying a subagent scratchpad file. */
export interface ScratchpadPanelProps {
  file: ScratchpadFile;
  onRefresh?: () => Promise<void> | void;
}
