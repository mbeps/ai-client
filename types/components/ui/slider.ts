import type { Slider as SliderPrimitive } from "@base-ui/react/slider";

/**
 * Props for the Slider component.
 */
export interface SliderProps extends SliderPrimitive.Root.Props {
  /** Optional custom class name for the root slider element. */
  className?: string;
  /** Whether to render discrete tick notches on the slider track. */
  showTicks?: boolean;
  /** Custom count or locations of notches. If not provided, computed from min, max, and step. */
  tickCount?: number;
}
