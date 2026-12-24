import { cn } from "@/lib/utils";
import type {
  PageContainerPadding,
  PageContainerProps,
  PageContainerVariant,
} from "@/types/components/shared/page-container";

const VARIANT_CLASSES: Record<PageContainerVariant, string> = {
  default: "max-w-7xl mx-auto",
  narrow: "max-w-5xl mx-auto",
  wide: "max-w-[1600px] mx-auto",
  full: "w-full",
  prose: "max-w-4xl mx-auto",
};

const PADDING_CLASSES: Record<PageContainerPadding, string> = {
  none: "",
  sm: "p-3 md:p-4",
  default: "p-4 md:p-8",
  lg: "p-6 md:p-12",
};

/**
 * Standardized page layout container component.
 * Provides configurable max-width constraints, padding levels,
 * and handles scrolling behavior across authenticated routes.
 */
export function PageContainer({
  children,
  variant = "default",
  scrollable = true,
  padding = "default",
  className,
  containerClassName,
  ...props
}: PageContainerProps) {
  return (
    <div
      data-slot="page-container"
      className={cn(
        "relative isolate min-h-0 w-full min-w-0",
        scrollable
          ? "h-full overflow-y-auto"
          : "flex h-full flex-col overflow-hidden",
        containerClassName,
      )}
      {...props}
    >
      <div
        data-slot="page-container-content"
        className={cn(
          "relative w-full min-w-0",
          !scrollable && "flex min-h-0 flex-1 flex-col",
          VARIANT_CLASSES[variant],
          PADDING_CLASSES[padding],
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
