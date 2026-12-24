import type { HydratableResource } from "@/types/hooks/use-resource-hydration";

export type UseEntityDetailRefreshOptions = {
  id: string;
  hasEntity: boolean;
  isHydrating: boolean;
  refresh: () => Promise<unknown>;
  resourceKey?: HydratableResource;
};
