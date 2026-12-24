/**
 * Represents a key-value pair for an HTTP header.
 *
 * @interface HeaderPair
 */
export interface HeaderPair {
  /** Unique client-side ID for stable React list rendering. */
  id: string;
  /** HTTP header name (e.g. X-Tenant-ID, Content-Type). */
  key: string;
  /** HTTP header value. */
  value: string;
}

/**
 * Props for HeaderPairsEditor component.
 *
 * @interface HeaderPairsEditorProps
 */
export interface HeaderPairsEditorProps {
  /** Array of header key-value pairs. */
  pairs: HeaderPair[];
  /** Callback fired when header pairs are added, modified, or removed. */
  onChange: (pairs: HeaderPair[]) => void;
  /** Whether the inputs are disabled (e.g. for installed community servers). */
  disabled?: boolean;
  /** Apply custom styling to inputs (edit form style). */
  styled?: boolean;
}
