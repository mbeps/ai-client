/**
 * Lightweight template summary injected into the system prompt catalog (Tier 1)
 * and used by the Context Meter.
 */
export interface UiTemplateSummary {
  name: string;
  description: string;
  defaultState: Record<string, unknown>;
}

/**
 * Serialized UI template record returned to client components via Server Actions.
 */
export interface UiTemplateItem {
  id: string;
  name: string;
  description: string;
  spec: string;
  defaultState: Record<string, unknown>;
  enabled: boolean;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Deduplicated recent inline UI spec discovered by scanning assistant messages.
 */
export interface RecentUiSpecItem {
  hash: string;
  previewSpec: string;
  chatId: string;
  createdAt: string;
}
