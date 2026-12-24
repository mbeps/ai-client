"use client";

import Link from "next/link";
import { type ComponentProps, type RefObject, useMemo, useRef } from "react";
import { Textarea } from "@/components/ui/textarea";
import {
  type InlineMentionToken,
  splitTextByInlineMentions,
} from "@/lib/chat/inline-mentions";
import { cn } from "@/lib/utils";

/**
 * Props for InlineMentionTextarea.
 */
export interface InlineMentionTextareaProps
  extends Omit<ComponentProps<typeof Textarea>, "value" | "ref"> {
  ref?: RefObject<HTMLTextAreaElement | null>;
  value: string;
  mentionTokens: InlineMentionToken[];
}

/**
 * Native textarea paired with a synchronized inline highlight overlay so selected
 * slash mentions render as clickable pills directly inside the composer while
 * preserving native caret, selection, IME, and keyboard behavior.
 */
export function InlineMentionTextarea({
  ref,
  value,
  mentionTokens,
  className,
  onScroll,
  ...textareaProps
}: InlineMentionTextareaProps) {
  const overlayRef = useRef<HTMLDivElement>(null);

  const segments = useMemo(
    () => splitTextByInlineMentions(value, mentionTokens),
    [value, mentionTokens],
  );
  const hasMentions = segments.some((s) => s.type === "mention");

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    if (overlayRef.current) {
      overlayRef.current.scrollTop = e.currentTarget.scrollTop;
      overlayRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
    onScroll?.(e);
  };

  return (
    <div className="relative">
      <Textarea
        ref={ref}
        value={value}
        onScroll={handleScroll}
        className={cn(
          "max-h-30 resize-none overflow-y-auto border-0 bg-transparent p-0 text-base leading-6 break-words whitespace-pre-wrap shadow-none focus-visible:ring-0 md:text-sm dark:bg-transparent",
          hasMentions && "caret-foreground text-transparent",
          className,
        )}
        {...textareaProps}
      />

      {hasMentions && (
        <div
          ref={overlayRef}
          aria-hidden="true"
          data-testid="inline-mention-overlay"
          className="pointer-events-none absolute inset-0 max-h-30 overflow-y-auto text-base leading-6 break-words whitespace-pre-wrap md:text-sm"
        >
          {segments.map((segment, index) => {
            if (segment.type === "text") {
              return (
                <span key={`t-${index}`} className="text-foreground">
                  {segment.value}
                </span>
              );
            }

            if (segment.mention.href) {
              return (
                <Link
                  key={`m-${index}`}
                  href={segment.mention.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  tabIndex={-1}
                  className="bg-primary/15 text-primary hover:bg-primary/25 pointer-events-auto rounded-sm transition-colors"
                >
                  {segment.value}
                </Link>
              );
            }

            return (
              <span
                key={`m-${index}`}
                className="rounded-sm bg-amber-500/15 text-amber-600 dark:text-amber-400"
              >
                {segment.value}
              </span>
            );
          })}
          {value.endsWith("\n") ? "\u200b" : null}
        </div>
      )}
    </div>
  );
}
