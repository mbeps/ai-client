import type { RagConfig } from "@/types/actions/knowledgebases/get-rag-config";

/**
 * Return value of {@link useRagConfig}, extending {@link RagConfig} with loading,
 * error, and retry state so UI pages can recover from transient fetch failures.
 *
 * @author Maruf Bepary
 */
export type UseRagConfigResult = RagConfig & {
  isLoading: boolean;
  error: string | null;
  retry: () => void;
};
