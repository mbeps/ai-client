import type { ReasoningEffort } from "@/types/schemas/providers/provider-registry";

/**
 * Props for the ReasoningEffortSelector component.
 *
 * @author Maruf Bepary
 */
export interface ReasoningEffortSelectorProps {
  /** Currently selected reasoning effort level. */
  value: ReasoningEffort;
  /** Callback fired when user selects a different reasoning effort. */
  onChange: (value: ReasoningEffort) => void;
  /** Whether selection interaction is disabled. */
  disabled?: boolean;
  /** Optional custom class name applied to trigger button. */
  className?: string;
}

/**
 * Props for the ReasoningEffortSlider component.
 *
 * @author Maruf Bepary
 */
export interface ReasoningEffortSliderProps {
  /** Currently selected reasoning effort level. */
  value: ReasoningEffort;
  /** Callback fired when user selects a different reasoning effort. */
  onChange: (value: ReasoningEffort) => void;
  /** Whether selection interaction is disabled. */
  disabled?: boolean;
  /** Optional custom class name applied to the container. */
  className?: string;
}

/**
 * Props for the ModelReasoningEffortCard component.
 */
export interface ModelReasoningEffortCardProps {
  /** Selected model ID or slug; card is hidden when unset or model lacks reasoning effort support. */
  modelId?: string | null;
  /** Currently selected reasoning effort level (defaults to `"medium"`). */
  value?: ReasoningEffort | null;
  /** Callback fired when user selects a different reasoning effort. */
  onChange: (value: ReasoningEffort) => void;
  /** Whether slider interaction is disabled. */
  disabled?: boolean;
  /** Optional custom class name applied to the card wrapper. */
  className?: string;
}
