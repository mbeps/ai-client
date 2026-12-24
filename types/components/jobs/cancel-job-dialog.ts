import type { JobItem } from "@/types/jobs";

/**
 * Represents cancel job dialog props.
 *
 * @author Maruf Bepary
 */
export interface CancelJobDialogProps {
  cancelTarget: JobItem | null;
  isPending: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}
