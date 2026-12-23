import { ArrowLeftRight } from "lucide-react";
import { getExportCounts } from "@/actions/data-transfer/get-export-counts";
import { PageHeader } from "@/components/page-header";
import { DataTransferClient } from "@/components/settings/data-transfer/data-transfer-client";
import { PageContainer } from "@/components/shared/page-container";
import { createEmptySectionCounts } from "@/lib/data-transfer/import-helpers";

/**
 * Centralized Import / Export settings page (`/settings/data`).
 */
export default async function DataTransferPage() {
  const res = await getExportCounts();
  const counts = res.ok ? res.value : createEmptySectionCounts();

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={<ArrowLeftRight className="size-8" />}
        title="Import / Export"
        description="Selectively export or import your workspace configuration, prompts, skills, workflows, and chats as JSON."
      />
      <DataTransferClient initialCounts={counts} />
    </PageContainer>
  );
}
