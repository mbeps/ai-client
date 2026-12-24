import { cva, type VariantProps } from "class-variance-authority";
import { Loader2Icon } from "lucide-react";
import type * as React from "react";
import { cn } from "@/lib/utils";
import type { SpinnerProps } from "@/types/components/ui/spinner";


/**
 * Size variants for the Spinner component.
 */
export const spinnerVariants = cva("text-muted-foreground animate-spin", {
  variants: {
    size: {
      default: "size-6",
      sm: "size-4",
      lg: "size-8",
      xl: "size-10",
    },
  },
  defaultVariants: {
    size: "default",
  },
});


/**
 * Accessible loading spinner component based on Shadcn UI patterns and Lucide icons.
 *
 * @param props.size - Size variant: "sm" (16px), "default" (24px), "lg" (32px), "xl" (40px).
 * @param props.label - Accessible text for screen readers (default: "Loading...").
 * @param props.className - Additional CSS classes to customize style or override size/color.
 */
export function Spinner({
  className,
  size,
  label = "Loading...",
  ...props
}: SpinnerProps) {
  return (
    <span
      role="status"
      aria-label={label}
      className="inline-flex items-center justify-center"
    >
      <Loader2Icon
        aria-hidden="true"
        className={cn(spinnerVariants({ size }), className)}
        {...props}
      />
      <span className="sr-only">{label}</span>
    </span>
  );
}
