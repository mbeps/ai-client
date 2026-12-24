import { cookies } from "next/headers";
import { AuthenticatedLayout } from "@/components/shared/authenticated-layout";
import { SettingsSidebar } from "@/components/sidebar/settings-sidebar";
import { UI_CONFIG } from "@/config/ui";
import { isCurrentUserStorageFull } from "@/lib/storage/current-user-storage";

/**
 * Authentication-guarded layout for all app settings routes.
 * Renders settings sidebar navigation within AuthenticatedLayout.
 * Requires active session — redirects unauthenticated users to login.
 * Route group: /settings/general, /settings/app, /settings/profile, /settings/prompts, /settings/connectors.
 *
 * @param children Settings sub-page content.
 * @returns Settings scaffold with sidebar and centered content area.
 * @author Maruf Bepary
 * @see AuthenticatedLayout for session validation and auth guards.
 */
export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [cookieStore, isStorageFull] = await Promise.all([
    cookies(),
    isCurrentUserStorageFull(),
  ]);
  const defaultSidebarOpen =
    cookieStore.get(UI_CONFIG.SIDEBAR.COOKIE_NAME)?.value !== "false";

  return (
    <AuthenticatedLayout
      sidebar={<SettingsSidebar />}
      defaultSidebarOpen={defaultSidebarOpen}
      isStorageFull={isStorageFull}
    >
      {children}
    </AuthenticatedLayout>
  );
}
