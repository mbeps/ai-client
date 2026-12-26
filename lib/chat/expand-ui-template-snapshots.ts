import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { uiTemplate } from "@/drizzle/schemas/ui-template-schema";
import { touchUiTemplatesLastUsed } from "@/lib/chat/resolve-ui-template";
import { scanTopLevelFences } from "@/lib/generative-ui/markdown-ui-utils";
import {
  expandTemplateSpec,
  hashUiSpecFence,
  parseTemplateRef,
} from "@/lib/generative-ui/template-utils";
import { getLogger } from "@/lib/logger";

const log = getLogger(["app", "chat", "ui-templates"]);

/**
 * Parsed UI template reference discovered inside a fenced markdown block.
 */
interface TemplateRefEntry {
  hash: string;
  slug: string;
  state?: Record<string, unknown>;
}

/**
 * Scans top-level `spec`/`ui` code fences in markdown and collects template references.
 */
function collectTemplateRefs(content: string): TemplateRefEntry[] {
  const lines = content.split("\n");
  const spans = scanTopLevelFences(lines);
  const refs: TemplateRefEntry[] = [];

  for (const span of spans) {
    if (span.endLine === null || (span.lang !== "spec" && span.lang !== "ui")) {
      continue;
    }
    const rawBody = lines.slice(span.startLine + 1, span.endLine).join("\n");
    const parsedRef = parseTemplateRef(rawBody);
    if (!parsedRef) {
      continue;
    }
    refs.push({
      hash: hashUiSpecFence(rawBody),
      slug: parsedRef.slug,
      state: parsedRef.state,
    });
  }

  return refs;
}

/**
 * Scans top-level `spec`/`ui` fences in persisted assistant markdown, expands
 * any `{ "$use": "<slug>", "state": { ... } }` references into immutable
 * standalone JSON snapshots keyed by `hashUiSpecFence(rawBody)`, and bumps
 * `lastUsedAt` for matched templates.
 *
 * Keeps `message.content` compact so future turns never re-pay full JSON tokens.
 */
export async function expandUiTemplateSnapshots(
  userId: string,
  content: string,
): Promise<Record<string, string> | undefined> {
  if (!content.includes("$use")) {
    return undefined;
  }

  const refs = collectTemplateRefs(content);
  if (refs.length === 0) {
    return undefined;
  }

  const uniqueSlugs = [...new Set(refs.map((r) => r.slug))];
  const rows = await db
    .select({
      id: uiTemplate.id,
      name: uiTemplate.name,
      spec: uiTemplate.spec,
      defaultState: uiTemplate.defaultState,
    })
    .from(uiTemplate)
    .where(
      and(
        eq(uiTemplate.userId, userId),
        eq(uiTemplate.enabled, true),
        inArray(uiTemplate.name, uniqueSlugs),
      ),
    );

  if (rows.length === 0) {
    return undefined;
  }

  const bySlug = new Map(rows.map((row) => [row.name, row]));
  const snapshots: Record<string, string> = {};
  const usedIds = new Set<string>();

  for (const ref of refs) {
    const template = bySlug.get(ref.slug);
    if (!template) {
      continue;
    }
    const expanded = expandTemplateSpec(
      template.spec,
      template.defaultState ?? {},
      ref.state,
    );
    if (!expanded.ok) {
      log.warn("Failed to expand UI template snapshot ({slug}): {error}", {
        slug: ref.slug,
        error: expanded.error,
      });
      continue;
    }
    snapshots[ref.hash] = JSON.stringify(expanded.spec);
    usedIds.add(template.id);
  }

  if (usedIds.size > 0) {
    await touchUiTemplatesLastUsed(userId, [...usedIds]);
  }

  return Object.keys(snapshots).length > 0 ? snapshots : undefined;
}
