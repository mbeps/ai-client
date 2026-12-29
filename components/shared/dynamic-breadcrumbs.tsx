"use client";

import { format } from "date-fns";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import { useShallow } from "zustand/react/shallow";
import { getKnowledgebase } from "@/actions/knowledgebases/get-knowledgebase";
import { listModels } from "@/actions/models/list-models";
import { listProviders } from "@/actions/providers/list-providers";
import { getSkill } from "@/actions/skills/get-skill";
import { getWorkflowRun } from "@/actions/workflow-runs/get-workflow-run";
import { getWorkflow } from "@/actions/workflows/get-workflow";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { getBuiltInAgentById } from "@/config/built-in-agents";
import { ROUTES } from "@/config/routes";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { AppException } from "@/lib/error/app-exception";
import { ERROR_CODE } from "@/lib/error/error-code";
import { getPathSegments } from "@/lib/get-path-segments";
import { getLogger } from "@/lib/logger";
import { fetchProviderRegistryWithCache } from "@/lib/providers/fetch-provider-registry-with-cache";
import {
  getHydrationEpoch,
  inFlightHydrations,
} from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";
import type { AppError } from "@/types/error/app-error";
import type { HydratableResource } from "@/types/hooks/use-resource-hydration";
import type { AiModelWithProvider } from "@/types/provider/ai-model-with-provider";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";
import type { Result } from "@/types/result";

const log = getLogger(["app", "breadcrumbs"]);

const ROUTE_LABELS: Record<string, string> = {
  chats: "Chats",
  projects: "Projects",
  agents: "Agents",
  knowledgebases: "Knowledge Bases",
  tools: "Tools",
  skills: "Skills",
  profile: "Profile",
  security: "Security",
  sessions: "Sessions",
  accounts: "Linked Accounts",
  danger: "Danger Zone",
  general: "General",
  settings: "Settings",
  models: "Models",
  providers: "Providers",
  connectors: "Connectors",
  memory: "Memory",
  app: "App",
  prompts: "Prompts",
  "workflow-builder": "Workflow Builder",
  translation: "Translation",
  new: "New",
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Fetches a registry list via a server action and throws if the response reports failure.
 */
async function fetchRegistryOrThrow<T>(
  key: "providers" | "models",
  fetcher: () => Promise<Result<T, AppError>>,
): Promise<T> {
  return fetchProviderRegistryWithCache(key, async () => {
    const res = await fetcher();
    if (!res.ok) {
      throw new AppException(res.error);
    }
    return res.value;
  });
}

function readLabelResource<T>(result: Result<T, AppError>): T | null {
  if (result.ok) return result.value;
  if (
    result.error.code === ERROR_CODE.NOT_FOUND ||
    result.error.code === ERROR_CODE.FORBIDDEN
  ) {
    return null;
  }
  throw new AppException(result.error);
}

const DYNAMIC_SEGMENT_RESOLVERS: Record<
  string,
  (segment: string) => Promise<string | null>
> = {
  workflowRun: async (segment) => {
    const run = readLabelResource(await getWorkflowRun(segment));
    return run ? format(new Date(run.createdAt), "dd/MM/yyyy HH:mm") : null;
  },
  workflows: async (segment) => {
    const workflow = readLabelResource(await getWorkflow(segment));
    return workflow?.name ?? null;
  },
  knowledgebases: async (segment) => {
    const knowledgebase = readLabelResource(await getKnowledgebase(segment));
    return knowledgebase?.name ?? null;
  },
  providers: async (segment) => {
    const list = await fetchRegistryOrThrow<AiProviderRow[]>(
      "providers",
      listProviders,
    );
    return list.find((p) => p.id === segment)?.name ?? null;
  },
  models: async (segment) => {
    const list = await fetchRegistryOrThrow<AiModelWithProvider[]>(
      "models",
      listModels,
    );
    const model = list.find((item) => item.id === segment);
    return model ? model.label || model.modelId : null;
  },
  skills: async (segment) => {
    const skill = readLabelResource(await getSkill(segment));
    return skill ? skill.displayName || skill.name : null;
  },
};

/**
 * Selects the dynamic breadcrumb resolver key matching the preceding path segment.
 */
function selectResolverKey(
  prevSegment: string | undefined,
  pathname: string,
): keyof typeof DYNAMIC_SEGMENT_RESOLVERS | null {
  if (pathname.startsWith(ROUTES.WORKFLOWS.AUTOMATIONS.path)) {
    if (prevSegment && UUID_REGEX.test(prevSegment)) return "workflowRun";
    if (prevSegment === "workflow-builder") return "workflows";
    return null;
  }
  if (prevSegment && prevSegment in DYNAMIC_SEGMENT_RESOLVERS) {
    return prevSegment as keyof typeof DYNAMIC_SEGMENT_RESOLVERS;
  }
  return null;
}

/**
 * Resolves a human-readable label for a dynamic route segment using the matching entity resolver.
 */
async function resolveDynamicSegmentLabel(
  segment: string,
  prevSegment: string | undefined,
  pathname: string,
): Promise<string | null | undefined> {
  const key = selectResolverKey(prevSegment, pathname);
  if (!key) return null;
  try {
    return await DYNAMIC_SEGMENT_RESOLVERS[key](segment);
  } catch (err) {
    const failure = err instanceof AppException ? err.error : null;
    log.warn(`Failed to resolve ${key} label`, {
      code: failure?.code,
      ref: failure?.code === ERROR_CODE.INTERNAL ? failure.ref : undefined,
    });
    return undefined;
  }
}

/**
 * Context values used to resolve breadcrumb labels from client stores and dynamic lookups.
 */
interface BreadcrumbLabelContext {
  isChatSegment: boolean;
  currentChatData?: {
    title?: string;
    projectId?: string | null;
    agentId?: string | null;
  };
  projects: Array<{ id: string; name: string }>;
  agents: Array<{ id: string; name: string }>;
  prompts: Array<{ id: string; title: string }>;
  skills: Array<{ id: string; name: string; displayName?: string | null }>;
  knowledgebases: Array<{ id: string; name: string }>;
  mcpServers: Array<{ id: string; name: string }>;
  workflows: Array<{ id: string; name: string }>;
  resolvedLabels: Record<string, string>;
}

/**
 * Attempts to resolve a breadcrumb segment label from already-loaded client store entities.
 */
function resolveStoreEntityLabel(
  segment: string,
  ctx: Omit<
    BreadcrumbLabelContext,
    "isChatSegment" | "currentChatData" | "resolvedLabels"
  >,
): string | undefined {
  return (
    ctx.projects.find((p) => p.id === segment)?.name ??
    ctx.agents.find((a) => a.id === segment)?.name ??
    getBuiltInAgentById(segment)?.name ??
    ctx.prompts.find((p) => p.id === segment)?.title ??
    (() => {
      const skill = ctx.skills.find((s) => s.id === segment);
      return skill ? skill.displayName || skill.name : undefined;
    })() ??
    ctx.knowledgebases.find((k) => k.id === segment)?.name ??
    ctx.mcpServers.find((s) => s.id === segment)?.name ??
    ctx.workflows.find((w) => w.id === segment)?.name
  );
}

/**
 * Formats a raw URL segment into a title-cased fallback label.
 */
function formatFallbackSegment(segment: string): string {
  const routeLabel = ROUTE_LABELS[segment.toLowerCase()];
  if (routeLabel) return routeLabel;
  return segment.charAt(0).toUpperCase() + segment.slice(1).replace(/-/g, " ");
}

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
 * Resolves the final display label for a breadcrumb segment from static labels, stores, or fallbacks.
 */
function resolveBreadcrumbDisplayLabel(
  segment: string,
  ctx: BreadcrumbLabelContext,
): string {
  if (ctx.isChatSegment && ctx.currentChatData?.title) {
    return ctx.currentChatData.title;
  }
  const storeLabel = resolveStoreEntityLabel(segment, ctx);
  if (storeLabel) return storeLabel;

  const resolved = ctx.resolvedLabels[segment];
  if (resolved) return resolved;

  return formatFallbackSegment(segment);
}

/**
 * Extracts the active chat ID from a list of pathname segments if present.
 */
function extractChatIdFromSegments(pathSegments: string[]): string | null {
  if (
    pathSegments[0] === "chats" &&
    pathSegments[1] &&
    UUID_REGEX.test(pathSegments[1])
  ) {
    return pathSegments[1];
  }
  if (
    (pathSegments[0] === "projects" || pathSegments[0] === "agents") &&
    pathSegments.length >= 3 &&
    pathSegments[2] &&
    UUID_REGEX.test(pathSegments[2])
  ) {
    return pathSegments[2];
  }
  return null;
}

/**
 * Dynamic breadcrumb component that generates navigation links based on the current URL.
 * Automatically maps technical path segments to user-friendly labels.
 *
 * @returns A Shadcn UI Breadcrumb component or null if at the root.
 */
export function DynamicBreadcrumbs() {
  const pathname = usePathname();
  const {
    projects,
    agents,
    prompts,
    skills,
    knowledgebases,
    mcpServers,
    workflows,
  } = useAppStore(
    useShallow((state) => ({
      projects: state.projects,
      agents: state.agents,
      prompts: state.prompts,
      skills: state.skills,
      knowledgebases: state.knowledgebases,
      mcpServers: state.mcpServers,
      workflows: state.workflows,
    })),
  );

  const pathSegments = React.useMemo(
    () => getPathSegments(pathname),
    [pathname],
  );
  const chatId = React.useMemo(
    () => extractChatIdFromSegments(pathSegments),
    [pathSegments],
  );

  const neededResources = React.useMemo<HydratableResource[]>(() => {
    const needed: HydratableResource[] = [];
    if (pathSegments.includes("projects") || chatId) needed.push("projects");
    if (pathSegments.includes("agents") || chatId) needed.push("agents");
    if (pathSegments.includes("prompts")) needed.push("prompts");
    if (pathSegments.includes("skills")) needed.push("skills");
    if (pathSegments.includes("knowledgebases")) needed.push("knowledgebases");
    if (pathSegments.includes("connectors")) needed.push("mcpServers");
    if (pathname.includes(ROUTES.WORKFLOWS.AUTOMATIONS.path)) {
      needed.push("workflows");
    }
    return needed;
  }, [pathSegments, pathname, chatId]);

  const { loadingResources } = useResourceHydration(neededResources);

  const currentChatData = useAppStore(
    useShallow((s) => {
      const chat = chatId ? s.chats[chatId] : undefined;
      return chat
        ? {
            title: chat.title,
            projectId: chat.projectId,
            agentId: chat.agentId,
          }
        : undefined;
    }),
  );

  const [resolvedLabels, setResolvedLabels] = React.useState<
    Record<string, string>
  >({});
  const resolvedLabelsRef = React.useRef(resolvedLabels);
  resolvedLabelsRef.current = resolvedLabels;
  const epochRef = React.useRef(getHydrationEpoch());

  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const inFlightSegmentsRef = React.useRef<Set<string>>(new Set());
  const attemptedSegmentsRef = React.useRef<{
    pathname: string;
    segments: Set<string>;
  }>({ pathname, segments: new Set() });

  const currentEpoch = getHydrationEpoch();
  if (epochRef.current !== currentEpoch) {
    epochRef.current = currentEpoch;
    resolvedLabelsRef.current = {};
    inFlightSegmentsRef.current.clear();
    attemptedSegmentsRef.current = { pathname, segments: new Set() };
  }

  if (attemptedSegmentsRef.current.pathname !== pathname) {
    attemptedSegmentsRef.current = { pathname, segments: new Set() };
  }

  const lastEffectEpochRef = React.useRef(currentEpoch);

  React.useEffect(() => {
    const capturedEpoch = getHydrationEpoch();
    if (lastEffectEpochRef.current !== capturedEpoch) {
      lastEffectEpochRef.current = capturedEpoch;
      setResolvedLabels({});
    }
    const segments = getPathSegments(pathname);
    const storeState = {
      projects,
      agents,
      prompts,
      skills,
      knowledgebases,
      mcpServers,
      workflows,
    };

    const toResolve = segments
      .map((segment, index) => ({ segment, prevSegment: segments[index - 1] }))
      .filter(({ segment, prevSegment }) => {
        if (!UUID_REGEX.test(segment)) return false;
        if (resolvedLabelsRef.current[segment]) return false;
        if (attemptedSegmentsRef.current.segments.has(segment)) return false;
        if (inFlightSegmentsRef.current.has(segment)) return false;
        if (chatId === segment && currentChatData) return false;
        const resolverKey = selectResolverKey(prevSegment, pathname);
        if (
          (resolverKey === "skills" ||
            resolverKey === "workflows" ||
            resolverKey === "knowledgebases") &&
          (loadingResources.includes(resolverKey) ||
            inFlightHydrations.has(resolverKey))
        ) {
          return false;
        }
        return !resolveStoreEntityLabel(segment, storeState);
      });

    if (toResolve.length === 0) return;

    const resolveAll = async () => {
      const updates: Record<string, string> = {};

      await Promise.all(
        toResolve.map(async ({ segment, prevSegment }) => {
          attemptedSegmentsRef.current.segments.add(segment);
          inFlightSegmentsRef.current.add(segment);
          try {
            const label = await resolveDynamicSegmentLabel(
              segment,
              prevSegment,
              pathname,
            );
            if (label) {
              updates[segment] = label;
            }
          } finally {
            if (getHydrationEpoch() === capturedEpoch) {
              inFlightSegmentsRef.current.delete(segment);
            }
          }
        }),
      );

      if (
        mountedRef.current &&
        getHydrationEpoch() === capturedEpoch &&
        Object.keys(updates).length > 0
      ) {
        setResolvedLabels((prev) => ({ ...prev, ...updates }));
      }
    };

    void resolveAll();
  }, [
    pathname,
    projects,
    agents,
    prompts,
    skills,
    knowledgebases,
    mcpServers,
    workflows,
    loadingResources,
    chatId,
    currentChatData,
  ]);

  if (pathSegments.length === 0) return null;

  return (
    <Breadcrumb>
      <BreadcrumbList className="max-md:flex-nowrap">
        {pathSegments.map((segment, index) => {
          const path = `/${pathSegments.slice(0, index + 1).join("/")}`;
          const href =
            index === 1 &&
            pathSegments[0] === "settings" &&
            segment === "models"
              ? ROUTES.SETTINGS.MODELS.path
              : path;
          const isLast = index === pathSegments.length - 1;
          const label = resolveBreadcrumbDisplayLabel(
            safeDecodeSegment(segment),
            {
              isChatSegment: chatId === segment,
              currentChatData,
              projects,
              agents,
              prompts,
              skills,
              knowledgebases,
              mcpServers,
              workflows,
              resolvedLabels,
            },
          );

          return (
            <React.Fragment key={href}>
              {index > 0 && <BreadcrumbSeparator className="max-md:shrink-0" />}
              <BreadcrumbItem className="max-md:min-w-0">
                {isLast ? (
                  <BreadcrumbPage className="max-md:truncate" title={label}>
                    {label}
                  </BreadcrumbPage>
                ) : (
                  <BreadcrumbLink
                    asChild
                    className="max-md:truncate"
                    title={label}
                  >
                    <Link href={href}>{label}</Link>
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </React.Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
