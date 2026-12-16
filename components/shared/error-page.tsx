"use client";

import { ArrowLeft, type LucideIcon, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "error-page"]);

/**
 * Represents error page props.
 *
 * @author Maruf Bepary
 */
interface ErrorPageProps {
  error: unknown;
  reset: () => void;
  heading: string;
  fallbackDescription: string;
  linkHref: string;
  linkLabel: string;
  linkIcon?: LucideIcon;
  resetIcon?: LucideIcon;
  useNativeLink?: boolean;
}

/**
 * Shared full-page error boundary UI for Next.js error.tsx files.
 * Logs the error to console, shows heading, dynamic error message with fallback,
 * optional error digest, a "Try again" button, and a back-navigation link.
 *
 * @param error - Next.js error boundary error object
 * @param reset - Next.js error boundary reset function
 * @param heading - Primary heading text (e.g. "Failed to load chat")
 * @param fallbackDescription - Description shown when error.message is empty
 * @param linkHref - href for the back navigation button
 * @param linkLabel - Label text for the back navigation button
 * @param linkIcon - Optional Lucide icon component for the back navigation button
 * @param resetIcon - Optional Lucide icon component for the "Try again" button
 */
export function ErrorPage({
  error,
  reset,
  heading,
  fallbackDescription,
  linkHref,
  linkLabel,
  linkIcon: LinkIcon = ArrowLeft,
  resetIcon: ResetIcon = RotateCcw,
  useNativeLink = false,
}: ErrorPageProps) {
  useEffect(() => {
    log.error("Page error", { error });
  }, [error]);

  const errorObj = error instanceof Error ? error : null;
  const errorMessage = errorObj?.message ?? "";
  const errorDigest =
    typeof error === "object" && error !== null && "digest" in error
      ? String((error as { digest?: unknown }).digest ?? "")
      : "";

  const isChunkError =
    errorObj?.name === "ChunkLoadError" ||
    /chunkloaderror|failed to load chunk|loading chunk/i.test(errorMessage);

  const handleReset = () => {
    if (isChunkError && typeof window !== "undefined") {
      window.location.reload();
      return;
    }
    reset();
  };

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
      <div className="flex flex-col items-center gap-2">
        <h2 className="text-xl font-semibold">{heading}</h2>
        <p className="text-muted-foreground max-w-md text-sm">
          {errorMessage || fallbackDescription}
        </p>
        {errorDigest && (
          <p className="text-muted-foreground font-mono text-xs">
            Error ID: {errorDigest}
          </p>
        )}
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={handleReset}>
          {ResetIcon && <ResetIcon className="mr-2 h-4 w-4" />}
          {isChunkError ? "Reload page" : "Try again"}
        </Button>
        <Button asChild variant="ghost">
          {useNativeLink ? (
            <a href={linkHref}>
              {LinkIcon && <LinkIcon className="mr-2 h-4 w-4" />}
              {linkLabel}
            </a>
          ) : (
            <Link href={linkHref}>
              {LinkIcon && <LinkIcon className="mr-2 h-4 w-4" />}
              {linkLabel}
            </Link>
          )}
        </Button>
      </div>
    </div>
  );
}
