import { cookies } from "next/headers";
import { AuthenticatedLayout } from "@/components/shared/authenticated-layout";
import { EntityOptions } from "@/components/shared/entity-options";
import { AppSidebar } from "@/components/sidebar/app-sidebar";
import { UI_CONFIG } from "@/config/ui";
import { isCurrentUserStorageFull } from "@/lib/storage/current-user-storage";

/**
 * Authentication-guarded layout for all protected main app routes.
 * Renders sidebar navigation and entity options header within AuthenticatedLayout.
 * Requires active session — redirects unauthenticated users to login.
 * Route group: /chats, /assistants, /projects, /settings.
 *
 * @param children - Route content (chats, assistants, projects, etc.).
 * @author Maruf Bepary
 * @see {@link AuthenticatedLayout} for session validation and auth guards.
 */
export default async function MainLayout({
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
      sidebar={<AppSidebar />}
      headerExtra={<EntityOptions />}
      defaultSidebarOpen={defaultSidebarOpen}
      isStorageFull={isStorageFull}
    >
      {children}
    </AuthenticatedLayout>
  );
}
