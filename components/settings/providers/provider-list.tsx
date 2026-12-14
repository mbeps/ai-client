"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { syncProviderModels } from "@/actions/models/sync-provider-models";
import { deleteProvider } from "@/actions/providers/delete-provider";
import { testProviderConnection } from "@/actions/providers/test-provider-connection";
import { toggleProvider } from "@/actions/providers/toggle-provider";
import { ProviderCard } from "@/components/settings/providers/provider-card";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/config/routes";
import { useApiError } from "@/hooks/use-api-error";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import type { AiModelRow } from "@/types/provider/ai-model-row";
import type { AiProviderRow } from "@/types/provider/ai-provider-row";

/**
 * Represents provider list props.
 *
 * @author Maruf Bepary
 */
type ProviderListProps = {
  providers: AiProviderRow[];
  models: AiModelRow[];
  onRefresh: () => Promise<void>;
};

/**
 * Lists all configured AI providers with search, toggle, test, sync, and delete controls.
 * Clicking a provider card's edit action navigates to the dedicated provider detail page.
 *
 * @param props.providers - Array of configured providers to display.
 * @param props.models - Array of models (for counting models per provider).
 * @param props.onRefresh - Callback to refresh the provider list after mutations.
 * @author Maruf Bepary
 */
export function ProviderList({
  providers,
  models: _models,
  onRefresh,
}: ProviderListProps) {
  const { handleApiError } = useApiError();
  const [search, setSearch] = useState("");
  const [providerToDelete, setProviderToDelete] =
    useState<AiProviderRow | null>(null);
  const [busyProviderId, setBusyProviderId] = useState<string | null>(null);

  const filteredProviders = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = query
      ? providers.filter(
          (p) =>
            p.name.toLowerCase().includes(query) ||
            p.baseUrl.toLowerCase().includes(query),
        )
      : providers;

    return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
  }, [providers, search]);

  const runAction = async (
    providerId: string,
    action: () => Promise<unknown>,
    fallbackError = "Provider action failed",
  ): Promise<void> => {
    setBusyProviderId(providerId);
    try {
      const res = await action();
      if (res && typeof res === "object" && "ok" in res && !res.ok) {
        handleApiError((res as { error?: unknown }).error, fallbackError);
        return;
      }
      invalidateProviderRegistryCache(undefined, { silent: true });
      await onRefresh();
    } catch (error) {
      handleApiError(error, fallbackError);
    } finally {
      setBusyProviderId(null);
    }
  };

  const handleTestConnection = async (providerId: string): Promise<void> => {
    setBusyProviderId(providerId);
    try {
      const result = await testProviderConnection(providerId);
      if (!result.ok) {
        handleApiError(result.error, "Connection failed");
        return;
      }
      toast.success("Connection successful");
    } catch (error) {
      handleApiError(error, "Connection failed");
    } finally {
      setBusyProviderId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search providers..."
          className="max-w-md"
        />
        <Button asChild>
          <Link href={ROUTES.SETTINGS.PROVIDERS.new}>
            <Plus className="mr-2 h-4 w-4" />
            Add Provider
          </Link>
        </Button>
      </div>

      {filteredProviders.length === 0 ? (
        <Card className="shadow-none">
          <CardHeader>
            <CardTitle className="text-base">No providers yet</CardTitle>
            <CardDescription>
              Add at least one provider before configuring models.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredProviders.map((provider) => (
            <ProviderCard
              key={provider.id}
              provider={provider}
              isBusy={busyProviderId === provider.id}
              onDelete={() => setProviderToDelete(provider)}
              onToggle={(checked) =>
                void runAction(provider.id, () =>
                  toggleProvider(provider.id, checked),
                )
              }
              onTest={() => void handleTestConnection(provider.id)}
              onSync={() =>
                void runAction(
                  provider.id,
                  async () => {
                    const result = await syncProviderModels(provider.id);
                    if (!result.ok) {
                      return result;
                    }
                    const data = result.value;
                    if (data.limitExceeded) {
                      toast.warning("Model Limit Reached", {
                        description: `Found ${data.totalDiscovered?.toLocaleString()} models; displaying first 1,000.`,
                      });
                    } else {
                      const message =
                        data.deleted > 0
                          ? `Sync complete: +${data.added}, ${data.unchanged} unchanged, -${data.deleted} removed`
                          : `Sync complete: +${data.added}, ${data.unchanged} unchanged`;
                      toast.success(message);
                    }
                    return result;
                  },
                  "Model sync failed",
                )
              }
            />
          ))}
        </div>
      )}

      <DeleteConfirmDialog
        isOpen={!!providerToDelete}
        onClose={() => setProviderToDelete(null)}
        title="Delete Provider"
        description={`Are you sure you want to delete "${providerToDelete?.name}"? This will also delete all associated models and cannot be undone.`}
        loading={busyProviderId === providerToDelete?.id}
        onConfirm={async () => {
          if (!providerToDelete) return;
          await runAction(providerToDelete.id, async () => {
            const res = await deleteProvider(providerToDelete.id);
            if (!res.ok) return res;
            toast.success("Provider deleted");
            setProviderToDelete(null);
            return res;
          });
        }}
      />
    </div>
  );
}
