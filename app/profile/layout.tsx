import { cookies } from "next/headers";
import { AuthenticatedLayout } from "@/components/shared/authenticated-layout";
import { PageContainer } from "@/components/shared/page-container";
import { ProfileSidebar } from "@/components/sidebar/profile-sidebar";
import { UI_CONFIG } from "@/config/ui";

/**
 * Authentication-guarded layout for all user profile routes.
 * Renders profile sidebar navigation within AuthenticatedLayout.
 * Requires active session — redirects unauthenticated users to login.
 * Route group: /profile/general, /profile/accounts, /profile/security, /profile/sessions, /profile/danger.
 *
 * @param children - Profile sub-page content.
 * @returns Profile scaffold with sidebar and centered content area.
 * @see AuthenticatedLayout for session validation and auth guards.
 */
export default async function ProfileLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const defaultSidebarOpen =
    cookieStore.get(UI_CONFIG.SIDEBAR.COOKIE_NAME)?.value !== "false";

  return (
    <AuthenticatedLayout
      sidebar={<ProfileSidebar />}
      defaultSidebarOpen={defaultSidebarOpen}
    >
      <PageContainer variant="default">{children}</PageContainer>
    </AuthenticatedLayout>
  );
}
