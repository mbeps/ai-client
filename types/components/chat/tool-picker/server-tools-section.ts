import type { DiscoveredTool } from "@/types/mcp/discovered-tool";

/**
 * Represents server content state.
 *
 * @author Maruf Bepary
 */
export type ServerContentState = {
  tools: DiscoveredTool[];
  loading: boolean;
  error: string | null;
};
