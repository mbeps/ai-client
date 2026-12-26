import type { HydratableResource } from "@/types/hooks/use-resource-hydration";

/** Options for refreshing a single entity detail view when missing or hydrating. */
export type UseEntityDetailRefreshOptions = {
  id: string;
  hasEntity: boolean;
  isHydrating: boolean;
  refresh: () => Promise<unknown>;
  resourceKey?: HydratableResource;
};
