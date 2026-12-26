"use client";

import { useEffect, useRef, useState } from "react";
import { getAttachmentArtifact } from "@/actions/attachments/get-attachment-artifact";
import { getHydrationEpoch } from "@/lib/store/hydrated-resources";
import type { ArtifactData } from "@/types/artifact/artifact-data";

/**
 * Cached preview payload stored for a previously fetched chat attachment.
 */
interface CachedArtifactPreview {
  content: string;
  error?: string;
}

/**
 * Fetches and caches attachment-backed artifact previews with generational
 * epoch and unmount guards so stale responses never overwrite state.
 */
export function useAttachmentArtifactPreview(
  artifact: ArtifactData | null,
  isOpen: boolean,
) {
  const [fetchedArtifacts, setFetchedArtifacts] = useState<
    Record<string, CachedArtifactPreview | undefined>
  >({});
  const fetchedArtifactsRef = useRef(fetchedArtifacts);
  const fetchingIdsRef = useRef<Set<string>>(new Set());
  const epochRef = useRef(getHydrationEpoch());
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const currentEpoch = getHydrationEpoch();
  if (epochRef.current !== currentEpoch) {
    epochRef.current = currentEpoch;
    fetchedArtifactsRef.current = {};
    fetchingIdsRef.current.clear();
  }

  const attachmentIdToFetch =
    isOpen && artifact?.attachmentId && !artifact.content
      ? artifact.attachmentId
      : null;

  useEffect(() => {
    if (!attachmentIdToFetch) return;
    if (fetchedArtifactsRef.current[attachmentIdToFetch] !== undefined) return;
    if (fetchingIdsRef.current.has(attachmentIdToFetch)) return;

    const capturedEpoch = getHydrationEpoch();
    let cancelled = false;
    fetchingIdsRef.current.add(attachmentIdToFetch);

    void getAttachmentArtifact(attachmentIdToFetch)
      .then((res) => {
        if (
          cancelled ||
          !isMountedRef.current ||
          getHydrationEpoch() !== capturedEpoch
        ) {
          return;
        }
        const entry: CachedArtifactPreview = res.ok
          ? { content: res.value.content }
          : {
              content: "",
              error: res.error.message || "Failed to load preview",
            };
        fetchedArtifactsRef.current = {
          ...fetchedArtifactsRef.current,
          [attachmentIdToFetch]: entry,
        };
        setFetchedArtifacts(fetchedArtifactsRef.current);
      })
      .catch(() => {
        if (
          cancelled ||
          !isMountedRef.current ||
          getHydrationEpoch() !== capturedEpoch
        ) {
          return;
        }
        const entry: CachedArtifactPreview = {
          content: "",
          error: "Failed to load preview",
        };
        fetchedArtifactsRef.current = {
          ...fetchedArtifactsRef.current,
          [attachmentIdToFetch]: entry,
        };
        setFetchedArtifacts(fetchedArtifactsRef.current);
      })
      .finally(() => {
        if (getHydrationEpoch() === capturedEpoch) {
          fetchingIdsRef.current.delete(attachmentIdToFetch);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [attachmentIdToFetch]);

  const fetchedEntry = artifact?.attachmentId
    ? fetchedArtifactsRef.current[artifact.attachmentId]
    : undefined;
  const resolvedArtifactContent =
    artifact?.attachmentId && !artifact.content
      ? (fetchedEntry?.content ?? "")
      : (artifact?.content ?? "");
  const isAttachmentLoading = Boolean(
    attachmentIdToFetch && fetchedEntry === undefined,
  );
  const attachmentLoadError = fetchedEntry?.error;

  return {
    resolvedArtifactContent,
    isAttachmentLoading,
    attachmentLoadError,
  };
}
