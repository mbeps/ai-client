import { AlertCircle, HardDrive } from "lucide-react";
import { getStorageSummary } from "@/actions/settings/get-storage-summary";
import { listStorageEntities } from "@/actions/settings/list-storage-entities";
import { listStorageItems } from "@/actions/settings/list-storage-items";
import { PageHeader } from "@/components/page-header";
import { StorageView } from "@/components/settings/storage/storage-view";
import { PageContainer } from "@/components/shared/page-container";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Settings storage page — server component displaying visual storage breakdowns,
 * file management, and workspace entity management (chats, projects, workflows,
 * knowledge bases, and custom agents).
 * Route: /settings/storage.
 */
export default async function SettingsStoragePage() {
  const [summaryRes, listRes, entitiesRes] = await Promise.all([
    getStorageSummary(),
    listStorageItems({ sort: "size_desc", page: 1, pageSize: 25 }),
    listStorageEntities({ sort: "size_desc", page: 1, pageSize: 25 }),
  ]);

  const errorMessage = !summaryRes.ok
    ? summaryRes.error.message
    : !listRes.ok
      ? listRes.error.message
      : !entitiesRes.ok
        ? entitiesRes.error.message
        : null;

  return (
    <PageContainer className="space-y-6">
      {summaryRes.ok && listRes.ok && entitiesRes.ok ? (
        <StorageView
          initialSummary={summaryRes.value}
          initialList={listRes.value}
          initialEntities={entitiesRes.value}
        />
      ) : (
        <>
          <PageHeader
            icon={<HardDrive className="size-8" />}
            title="Storage"
            description="See what's taking up space and free up room anytime."
          />
          <Card role="alert">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base leading-tight">
                <AlertCircle className="text-destructive size-4" />
                Unable to load storage details
              </CardTitle>
              <CardDescription>{errorMessage}</CardDescription>
            </CardHeader>
          </Card>
        </>
      )}
    </PageContainer>
  );
}
