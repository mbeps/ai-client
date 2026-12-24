import type { ComponentProps, RefObject } from "react";
import type { Textarea } from "@/components/ui/textarea";
import type { InlineMentionToken } from "@/types/lib/chat/inline-mentions";

/**
 * Props for InlineMentionTextarea.
 */
export interface InlineMentionTextareaProps
  extends Omit<ComponentProps<typeof Textarea>, "value" | "ref"> {
  ref?: RefObject<HTMLTextAreaElement | null>;
  value: string;
  mentionTokens: InlineMentionToken[];
}
