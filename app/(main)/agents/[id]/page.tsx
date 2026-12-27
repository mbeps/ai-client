import { notFound } from "next/navigation";
import { getAgent } from "@/actions/agents/get-agent";
import { AgentDetailClient } from "@/components/agent/agent-detail-client";
import { getBuiltInAgentById } from "@/config/built-in-agents";
import { mapAgentRowToEntity } from "@/lib/agents/map-agent-row";
import { ERROR_CODE } from "@/lib/error/error-code";

/**
 * Agent detail & workspace page (/agents/[id]).
 * Resolves built-in and authorized custom agents on the server so missing or
 * inaccessible IDs return a real HTTP 404 before streaming begins.
 */
export default async function AgentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;
  let agentId: string;
  try {
    agentId = decodeURIComponent(rawId);
  } catch {
    notFound();
  }
  if (!agentId || agentId === "new") notFound();

  const builtIn = getBuiltInAgentById(agentId);
  if (builtIn) {
    return <AgentDetailClient agentId={agentId} initialAgent={builtIn} />;
  }

  const res = await getAgent(agentId);
  if (!res.ok) {
    if (
      res.error.code === ERROR_CODE.NOT_FOUND ||
      res.error.code === ERROR_CODE.FORBIDDEN
    ) {
      notFound();
    }
    throw new Error(res.error.message || "Failed to load agent");
  }

  const initialAgent = {
    ...mapAgentRowToEntity(res.value),
    ...(res.value.access ? { access: res.value.access } : {}),
    usedByCount: 0,
    createdAt: new Date(res.value.createdAt),
    updatedAt: new Date(res.value.updatedAt),
  };

  return <AgentDetailClient agentId={agentId} initialAgent={initialAgent} />;
}
