import { env } from "@/config/env";

/**
 * Computes maximum tool step allowance for orchestrator.
 *
 * @param isSubagentDelegationEnabled - Target is subagent delegation enabled
 * @returns The resolved result
 * @author Maruf Bepary
 */
export function resolveOrchestratorMaxSteps(
  isSubagentDelegationEnabled: boolean,
): number {
  return isSubagentDelegationEnabled
    ? Math.max(env.CHAT_MAX_STEPS * 2, 20)
    : env.CHAT_MAX_STEPS;
}
