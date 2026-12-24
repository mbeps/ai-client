import { AlertCircle, LayoutDashboard } from "lucide-react";
import { getDashboardStats } from "@/actions/settings/get-dashboard-stats";
import { PageHeader } from "@/components/page-header";
import { DashboardView } from "@/components/settings/dashboard-view";
import { PageContainer } from "@/components/shared/page-container";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Settings dashboard page — server component displaying user-scoped workspace counts,
 * storage/RAG totals, workflow run statuses, and 30-day chat activity.
 * Route: /settings/dashboard.
 */
export default async function SettingsDashboardPage() {
  const statsRes = await getDashboardStats();

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={<LayoutDashboard className="size-8" />}
        title="Dashboard"
        description="Overview of your workspace activity, storage, and run statuses."
      />
      {statsRes.ok ? (
        <DashboardView stats={statsRes.value} />
      ) : (
        <Card role="alert">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base leading-tight">
              <AlertCircle className="text-destructive size-4" />
              Unable to load dashboard stats
            </CardTitle>
            <CardDescription>{statsRes.error.message}</CardDescription>
          </CardHeader>
        </Card>
      )}
    </PageContainer>
  );
}
