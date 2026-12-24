import type { VariantProps } from "class-variance-authority";
import type * as React from "react";
import type { spinnerVariants } from "@/components/ui/spinner";

export interface SpinnerProps
  extends React.ComponentProps<"svg">,
    VariantProps<typeof spinnerVariants> {
  /** Accessible label for screen readers. Defaults to "Loading...". */
  label?: string;
}
