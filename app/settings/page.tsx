import { redirect } from "next/navigation";
import { ROUTES } from "@/config/routes";

/**
 * Settings root page that redirects to the dashboard settings tab.
 * Route: /settings. Server-side redirect — no UI rendered.
 * Protected route — requires active authentication.
 *
 * @returns Never returns; always redirects to /settings/dashboard.
 * @author Maruf Bepary
 * @see SettingsLayout for parent layout with sidebar.
 */
export default function SettingsPage() {
  redirect(ROUTES.SETTINGS.DASHBOARD.path);
}
