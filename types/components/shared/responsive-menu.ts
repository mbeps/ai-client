/**
 * Represents menu item.
 *
 * @author Maruf Bepary
 */
export interface MenuItem {
  /** Display label shown to the user. */
  label: string;
  /** Optional label override when flattened inside the mobile drawer. */
  mobileLabel?: string;
  /** Optional icon element (lucide-react icon recommended) rendered before the label. */
  icon?: React.ReactNode;
  /** Callback executed when the menu item is clicked. */
  onClick?: () => void;
  /** Optional target URL for link navigation. */
  href?: string;
  /** Visual indicator that this item performs a destructive action (e.g. delete). */
  isDestructive?: boolean;
  /** When true, hides the item from the menu. Useful for conditional actions. */
  hidden?: boolean;
  /** When true, renders a visual separator line above this item. */
  separator?: boolean;
  /** Optional nested items rendered as a submenu on desktop and flattened on mobile. */
  subItems?: MenuItem[];
}

/**
 * Represents responsive menu props.
 *
 * @author Maruf Bepary
 */
export interface ResponsiveMenuProps {
  /** Optional custom trigger button; defaults to three-dot icon button if omitted. */
  trigger?: React.ReactNode;
  /** Additional classes for the desktop dropdown surface. */
  menuContentClassName?: string;
  /** Heading displayed at the top of the mobile drawer. */
  title: string;
  /** Array of menu actions with labels, icons, and callbacks. */
  items: MenuItem[];
  /** Whether the component is rendering on a mobile device; controls Drawer vs DropdownMenu. */
  isMobile: boolean;
}
