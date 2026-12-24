import { ROUTES } from "@/config/routes";

export type InlineMentionKind =
  | "skill"
  | "prompt"
  | "mcp-prompt"
  | "kb"
  | "assistant"
  | "attachment";

export interface InlineMentionToken {
  /** Slash-prefixed text matched inside composer/message content (e.g. "/writing-code"). */
  token: string;
  /** Target detail page route when clickable. */
  href?: string;
  /** Resource kind used for visual styling and icons. */
  kind: InlineMentionKind;
}

export type InlineMentionSegment =
  | { type: "text"; value: string }
  | { type: "mention"; value: string; mention: InlineMentionToken };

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

/**
 * Normalises a raw mention label into a leading-slash token, returning null when blank.
 *
 * @param raw - Raw mention label from a skill, prompt, KB, assistant, or attachment.
 * @returns Slash-prefixed token string, or null when empty/whitespace-only.
 */
export function normalizeSlashToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Builds a deduplicated, longest-first list of inline mention tokens from active selections.
 * Empty/whitespace-only labels are ignored so bare `"/"` never matches prose.
 *
 * @param sources - Selected assistant, prompts, skills, and knowledgebases.
 * @returns Deduplicated tokens sorted longest-first for unambiguous matching.
 */
export function buildInlineMentionTokens(
  sources: InlineMentionSources,
): InlineMentionToken[] {
  const byLower = new Map<string, InlineMentionToken>();

  const register = (raw: string, entry: Omit<InlineMentionToken, "token">) => {
    const token = normalizeSlashToken(raw);
    if (!token) return;
    const key = token.toLowerCase();
    if (!byLower.has(key)) {
      byLower.set(key, { token, ...entry });
    }
  };

  for (const skill of sources.skills ?? []) {
    register(skill.name, {
      href: ROUTES.SETTINGS.SKILLS.detail(skill.id),
      kind: "skill",
    });
  }

  for (const prompt of sources.prompts ?? []) {
    const isMcp = Boolean(prompt.isMcp || prompt.id.startsWith("mcp:"));
    const fallbackId = isMcp
      ? prompt.id.split(":").slice(2).join(":") || prompt.id
      : prompt.id;
    const label = isMcp
      ? prompt.title?.trim() || prompt.shortcut?.trim() || fallbackId
      : prompt.shortcut?.trim() || prompt.title?.trim() || prompt.id;
    register(label, {
      href: isMcp ? undefined : ROUTES.SETTINGS.PROMPTS.detail(prompt.id),
      kind: isMcp ? "mcp-prompt" : "prompt",
    });
  }

  for (const kb of sources.knowledgebases ?? []) {
    register(kb.name, {
      href: ROUTES.KNOWLEDGEBASES.detail(kb.id),
      kind: "kb",
    });
  }

  for (const att of sources.attachments ?? []) {
    register(att.name, {
      kind: "attachment",
    });
  }

  if (sources.assistant) {
    register(sources.assistant.name, {
      href: sources.assistant.id
        ? ROUTES.AGENTS.detail(sources.assistant.id)
        : undefined,
      kind: "assistant",
    });
  }

  return Array.from(byLower.values()).sort(
    (a, b) => b.token.length - a.token.length,
  );
}

/**
 * Splits text into plain text and inline mention segments using whitespace/punctuation boundaries.
 * Prevents matching slashes embedded inside URLs (e.g. `https://example.com/writing-code`).
 *
 * @param text - Raw user message or composer draft text.
 * @param tokens - Active inline mention tokens (longest-first).
 * @returns Ordered list of text and mention segments.
 */
export function splitTextByInlineMentions(
  text: string,
  tokens: InlineMentionToken[],
): InlineMentionSegment[] {
  if (!text || tokens.length === 0) {
    return text ? [{ type: "text", value: text }] : [];
  }

  const lookup = new Map(tokens.map((t) => [t.token.toLowerCase(), t]));
  const pattern = tokens.map((t) => escapeRegex(t.token)).join("|");
  const regex = new RegExp(
    `(^|[\\s([{"'])(${pattern})(?=$|[\\s.,!?;:)\\]}"'])`,
    "gi",
  );

  const segments: InlineMentionSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(regex)) {
    const matchIndex = match.index;
    const prefix = match[1];
    const tokenText = match[2];
    const tokenStart = matchIndex + prefix.length;

    if (tokenStart > lastIndex) {
      segments.push({ type: "text", value: text.slice(lastIndex, tokenStart) });
    }

    const mention = lookup.get(tokenText.toLowerCase())!;
    segments.push({ type: "mention", value: tokenText, mention });
    lastIndex = tokenStart + tokenText.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: "text", value: text.slice(lastIndex) });
  }

  return segments;
}
