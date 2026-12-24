const KB = 1024;
const MB = KB * 1024;
const GB = MB * 1024;

/**
 * Formats byte size into a human-readable string (B, KB, MB, GB).
 * Returns null for missing, non-positive, or non-finite values so inline cards can omit empty sizes.
 *
 * @param bytes - Byte count to format
 * @returns Formatted label or null when size is unavailable
 * @author Maruf Bepary
 */
export function formatFileSize(bytes?: number): string | null {
  if (!bytes || bytes <= 0 || !Number.isFinite(bytes)) return null;
  if (bytes < KB) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / KB).toFixed(1)} KB`;
  if (bytes < GB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${(bytes / GB).toFixed(1)} GB`;
}

/**
 * Formats a total storage byte count, always displaying "0 B" when empty or invalid.
 *
 * @param bytes - Total byte count
 * @returns Non-empty formatted storage string
 * @author Maruf Bepary
 */
export function formatStorageTotal(bytes: number): string {
  return formatFileSize(bytes) ?? "0 B";
}
