import type { HTMLAttributes, ReactNode } from "react";

/**
 * Represents page container variant.
 *
 * @author Maruf Bepary
 */
export type PageContainerVariant =
  | "default"
  | "narrow"
  | "wide"
  | "full"
  | "prose";

/**
 * Represents page container padding.
 *
 * @author Maruf Bepary
 */
export type PageContainerPadding = "none" | "sm" | "default" | "lg";

/**
 * Represents page container props.
 *
 * @author Maruf Bepary
 */
export interface PageContainerProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  /**
   * Maximum width constraint variant for the inner content wrapper.
   * - `default`: max-w-7xl mx-auto (standard dashboards, listings, forms)
   * - `narrow`: max-w-5xl mx-auto (focused forms, detail settings)
   * - `wide`: max-w-[1600px] mx-auto (dense data grids)
   * - `full`: w-full (full-bleed workbenches, IDEs, editors)
   * - `prose`: max-w-4xl mx-auto (documentation, reading views)
   * @default "default"
   */
  variant?: PageContainerVariant;
  /**
   * Vertical scrolling behavior.
   * - `true`: h-full overflow-y-auto (for standard documents, forms, lists)
   * - `false`: h-full overflow-hidden flex flex-col (for split pane workbenches, chat, IDEs)
   * @default true
   */
  scrollable?: boolean;
  /**
   * Content padding level.
   * - `none`: no padding (flush to edge)
   * - `sm`: p-3 md:p-4
   * - `default`: p-4 md:p-8
   * - `lg`: p-6 md:p-12
   * @default "default"
   */
  padding?: PageContainerPadding;
  /**
   * Optional custom CSS class for the outer container.
   */
  containerClassName?: string;
}
