/** Candidate workspace resources used to resolve inline slash/mention tokens. */
export interface InlineMentionSources {
  assistant?: { id?: string; name: string } | null;
  prompts?: Array<{
    id: string;
    title?: string;
    shortcut?: string;
    isMcp?: boolean;
  }>;
  skills?: Array<{ id: string; name: string; displayName?: string }>;
  knowledgebases?: Array<{ id: string; name: string }>;
  attachments?: Array<{ id: string; name: string }>;
}

/** Resource category represented by an inline mention token. */
export type InlineMentionKind =
  | "skill"
  | "prompt"
  | "mcp-prompt"
  | "kb"
  | "assistant"
  | "attachment";

/** Resolved inline mention token with display text, optional route, and resource kind. */
export interface InlineMentionToken {
  /** Slash-prefixed text matched inside composer/message content (e.g. "/writing-code"). */
  token: string;
  /** Target detail page route when clickable. */
  href?: string;
  /** Resource kind used for visual styling and icons. */
  kind: InlineMentionKind;
}

/** Discriminated text or resolved mention segment produced when tokenizing content. */
export type InlineMentionSegment =
  | { type: "text"; value: string }
  | { type: "mention"; value: string; mention: InlineMentionToken };
