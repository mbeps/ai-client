/**
 * Decodes a URI path segment safely, returning the raw segment on malformed encoding.
 *
 * @param segment - Encoded URL path segment
 * @returns Decoded string or the original segment
 */
function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Extracts a filename from a URL string, stripping query parameters and hash fragments.
 *
 * @param url - Resource URL to parse.
 * @param fallback - Fallback name if no filename can be parsed.
 * @returns Clean decoded filename.
 */
export function extractFilenameFromUrl(
  url: string,
  fallback = "download",
): string {
  try {
    const parsed = new URL(url, "http://localhost");
    const pathname = parsed.pathname;
    const lastSegment = pathname.substring(pathname.lastIndexOf("/") + 1);
    if (lastSegment) {
      return safeDecodeSegment(lastSegment);
    }
  } catch {
    // If URL parsing fails, extract from raw string
    const match = url.match(/\/([^/?#]+)(?:[?#]|$)/);
    if (match?.[1]) {
      return safeDecodeSegment(match[1]);
    }
  }
  return fallback;
}

const ALLOWED_DOWNLOAD_PROTOCOL_REGEX = /^(https?|blob|data):/i;

/**
 * Initiates a browser file download without navigating away from the current page.
 * Attempts to fetch as a blob first to force download naming; falls back to an anchor
 * tag targeting a new context if CORS or network policies reject the fetch.
 *
 * @param url - Resource URL to download.
 * @param filename - Optional custom filename for the downloaded file.
 * @author Maruf Bepary
 */
export async function downloadFile(
  url: string,
  filename?: string,
): Promise<void> {
  const trimmedUrl = url.trim();
  if (
    typeof window === "undefined" ||
    !trimmedUrl ||
    !ALLOWED_DOWNLOAD_PROTOCOL_REGEX.test(trimmedUrl)
  ) {
    return;
  }

  const targetFilename = filename?.trim() || extractFilenameFromUrl(trimmedUrl);

  // If already a blob or data URL, trigger direct anchor download
  if (/^(blob|data):/i.test(trimmedUrl)) {
    triggerAnchorDownload(trimmedUrl, targetFilename);
    return;
  }

  try {
    const response = await fetch(trimmedUrl, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch file: ${response.statusText}`);
    }

    const blob = await response.blob();
    const objectUrl = window.URL.createObjectURL(blob);
    triggerAnchorDownload(objectUrl, targetFilename);
    setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
  } catch (error) {
    // Fallback for CORS restricted origins (e.g., direct S3/MinIO signed URLs without CORS)
    const isStorageOrLocal =
      trimmedUrl.includes(":9000") ||
      trimmedUrl.includes("X-Amz-Signature") ||
      trimmedUrl.includes("X-Amz-Credential") ||
      trimmedUrl.includes("localhost") ||
      trimmedUrl.includes("127.0.0.1") ||
      trimmedUrl.includes("[::1]") ||
      trimmedUrl.includes("/attachments/") ||
      trimmedUrl.includes("/agent-outputs/") ||
      trimmedUrl.includes("/workflow-outputs/") ||
      trimmedUrl.includes("/workflow-inputs/") ||
      trimmedUrl.includes("/ai-client-uploads/");
    if (!isStorageOrLocal) {
      triggerAnchorDownload(trimmedUrl, targetFilename, true);
    } else {
      throw error;
    }
  }
}

/**
 * Triggers an anchor click download.
 *
 * @param href - Download target href.
 * @param filename - Target filename.
 * @param openInNewTab - Whether to open in new tab (used as CORS fallback).
 */
function triggerAnchorDownload(
  href: string,
  filename: string,
  openInNewTab = false,
): void {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  if (openInNewTab) {
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
  }
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}
