"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

/**
 * Displays a one-shot toast for MCP OAuth callback query parameters
 * (`oauth`, `error`, `error_description`, `ref`) and removes them from the URL.
 *
 * @param basePath - Clean route path to restore after stripping OAuth params.
 */
export function useMcpOAuthCallbackToast(basePath: string): void {
  const router = useRouter();
  const handledOAuthQueryRef = useRef<string | null>(null);

  useEffect(() => {
    const search = window.location.search;
    if (!search || handledOAuthQueryRef.current === search) return;
    const params = new URLSearchParams(search);
    const oauthStatus = params.get("oauth");
    const oauthError = params.get("error");
    const errorDescription = params.get("error_description");
    const ref = params.get("ref");
    if (!oauthStatus && !oauthError && !errorDescription && !ref) return;

    handledOAuthQueryRef.current = search;
    if (oauthStatus === "connected") {
      toast.success("OAuth 2.1 connected successfully!");
    } else if (oauthError) {
      const detail = errorDescription || oauthError;
      toast.error(
        `OAuth connection failed: ${detail}${ref ? ` (Ref: ${ref})` : ""}`,
      );
    }

    params.delete("oauth");
    params.delete("error");
    params.delete("error_description");
    params.delete("ref");
    const nextSearch = params.toString();
    router.replace(nextSearch ? `${basePath}?${nextSearch}` : basePath, {
      scroll: false,
    });
  }, [basePath, router]);
}
