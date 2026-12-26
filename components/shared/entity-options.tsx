"use client";

import { usePathname } from "next/navigation";
import { AgentOptions } from "@/components/agent/agent-options";
import { ChatOptions } from "@/components/chat/chat-options";
import { KnowledgebaseOptions } from "@/components/knowledgebase/knowledgebase-options";
import { ProjectOptions } from "@/components/project/project-options";
import { useKnowledgebases } from "@/hooks/use-knowledgebases";
import { getPathSegments } from "@/lib/get-path-segments";
import { useAppStore } from "@/lib/store/use-app-store";

/**
 * Matched entity type and ID extracted from pathname segments.
 */
type EntityRouteMatch =
  | { kind: "chat"; id: string }
  | { kind: "project"; id: string }
  | { kind: "agent"; id: string }
  | { kind: "knowledgebase"; id: string }
  | null;

/**
 * Safely decodes a URI-encoded path segment, returning the original string on decode errors.
 */
function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Matches pathname segments against known entity detail routes.
 */
function matchEntityRoute(segments: string[]): EntityRouteMatch {
  if (segments.length === 2) {
    const [root, id] = segments;
    if (root === "chats") return { kind: "chat", id };
    if (root === "projects" && id !== "new") return { kind: "project", id };
    if (root === "agents" && id !== "new") {
      return { kind: "agent", id: safeDecodeSegment(id) };
    }
    if (root === "knowledgebases" && id !== "new") {
      return { kind: "knowledgebase", id };
    }
  }
  if (segments.length === 3) {
    const [root, , chatId] = segments;
    if (root === "projects" || root === "agents") {
      return { kind: "chat", id: chatId };
    }
  }
  return null;
}

/**
 * Global component rendered in the main header that contextually provides
 * management options (rename, delete, etc.) based on the current URL.
 * Uses strict route-shape matching so chat subroutes never fall back to
 * deleting a parent Project or Agent before chat hydration.
 *
 * @returns An options dropdown for the current entity, or null if no entity matches.
 */
export function EntityOptions() {
  const pathname = usePathname();
  const segments = getPathSegments(pathname);
  const match = matchEntityRoute(segments);

  const chat = useAppStore((s) =>
    match?.kind === "chat" ? s.chats[match.id] : undefined,
  );
  const project = useAppStore((s) =>
    match?.kind === "project"
      ? s.projects.find((p) => p.id === match.id)
      : undefined,
  );
  const agent = useAppStore((s) =>
    match?.kind === "agent"
      ? s.agents.find((a) => a.id === match.id)
      : undefined,
  );

  const { normalizedKnowledgebases } = useKnowledgebases({
    enabled: match?.kind === "knowledgebase",
  });

  if (!match) return null;

  if (match.kind === "chat") {
    return chat ? <ChatOptions chat={chat} /> : null;
  }
  if (match.kind === "project") {
    return project ? <ProjectOptions project={project} /> : null;
  }
  if (match.kind === "agent") {
    return agent ? <AgentOptions agent={agent} /> : null;
  }

  const kb = normalizedKnowledgebases.find((item) => item.id === match.id);
  return kb ? <KnowledgebaseOptions kb={kb} /> : null;
}
