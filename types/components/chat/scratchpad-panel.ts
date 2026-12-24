import type { ScratchpadFile } from "@/types/actions/subagents/get-scratchpad";

export interface ScratchpadPanelProps {
  file: ScratchpadFile;
  onRefresh?: () => Promise<void> | void;
}
