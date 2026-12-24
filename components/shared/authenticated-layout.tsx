"use client";

import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { DynamicBreadcrumbs } from "@/components/shared/dynamic-breadcrumbs";
import { AppShellSkeleton } from "@/components/skeletons/app-shell-skeleton";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { ROUTES } from "@/config/routes";
import { authClient } from "@/lib/auth/auth-client";
import { isStorageAllowedRoute } from "@/lib/storage/storage-helpers";
import { resetClientState } from "@/lib/store/reset-client-state";

/**
 * Represents authenticated layout props.
 *
 * @author Maruf Bepary
 */
interface AuthenticatedLayoutProps {
  children: React.ReactNode;
  sidebar: React.ReactNode;
  headerExtra?: React.ReactNode;
  contentClassName?: string;
  showBreadcrumbs?: boolean;
  defaultSidebarOpen?: boolean;
  isStorageFull?: boolean;
}

/**
 * A shared layout component for authenticated routes.
 * Handles session checking, sidebar state, and consistent header structure.
 *
 * @param children - The main content to render.
 * @param sidebar - The sidebar component to use (e.g., AppSidebar, SettingsSidebar).
 * @param headerExtra - Optional extra components to render in the header (e.g., EntityOptions).
 * @param contentClassName - Optional CSS classes for the content wrapper.
 * @param showBreadcrumbs - Whether to show the breadcrumbs in the header (default: true).
 * @param isStorageFull - Whether global storage has reached or exceeded MAX_STORAGE_MB.
 */
export function AuthenticatedLayout({
  children,
  sidebar,
  headerExtra,
  contentClassName,
  showBreadcrumbs = true,
  defaultSidebarOpen = true,
  isStorageFull = false,
}: AuthenticatedLayoutProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, isPending } = authClient.useSession();
  const lastUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (isPending) return;
    const currentUserId = session?.user?.id ?? null;
    if (
      lastUserIdRef.current !== null &&
      lastUserIdRef.current !== currentUserId
    ) {
      resetClientState();
    }
    if (currentUserId) {
      lastUserIdRef.current = currentUserId;
    } else {
      lastUserIdRef.current = null;
      router.replace(ROUTES.AUTH.LOGIN.path);
    }
  }, [session, isPending, router]);

  useEffect(() => {
    if (isPending || !session || !isStorageFull) return;
    if (pathname && !isStorageAllowedRoute(pathname)) {
      router.replace(ROUTES.SETTINGS.STORAGE.path);
    }
  }, [isPending, isStorageFull, pathname, router, session]);

  if (isPending || !session) {
    return <AppShellSkeleton />;
  }

  const isOnStoragePage =
    pathname === ROUTES.SETTINGS.STORAGE.path ||
    pathname?.startsWith(`${ROUTES.SETTINGS.STORAGE.path}/`);

  return (
    <div className="h-dvh w-full overflow-hidden">
      <SidebarProvider
        className="h-full min-h-0"
        defaultOpen={defaultSidebarOpen}
      >
        {sidebar}
        <main className="bg-background relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <header className="bg-background flex h-14 items-center gap-2 border-b px-4 md:gap-4 lg:h-[60px] max-md:[&>:not(:nth-child(2))]:shrink-0">
            <SidebarTrigger />
            <div className="w-full flex-1 max-md:min-w-0">
              {showBreadcrumbs && <DynamicBreadcrumbs />}
            </div>
            {headerExtra}
          </header>
          {isStorageFull && (
            <div
              role="alert"
              className="bg-destructive/10 text-destructive border-destructive/20 flex items-center gap-2 border-b px-4 py-2 text-xs font-medium"
            >
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>
                App-wide storage limit reached. Features are paused until space
                is freed.
              </span>
              {!isOnStoragePage && (
                <Link
                  href={ROUTES.SETTINGS.STORAGE.path}
                  className="ml-auto underline underline-offset-2"
                >
                  Manage storage
                </Link>
              )}
            </div>
          )}
          <div
            className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${contentClassName || "overflow-hidden"}`}
          >
            {children}
          </div>
        </main>
      </SidebarProvider>
    </div>
  );
}
