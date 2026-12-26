"use client";

import {
  LogOut,
  Monitor,
  Moon,
  Settings,
  Sun,
  SunMoon,
  User,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import type * as React from "react";
import { FaGithub } from "react-icons/fa6";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { ROUTES } from "@/config/routes";
import { SITE_CONFIG } from "@/config/site";
import { authClient } from "@/lib/auth/auth-client";
import { resetClientState } from "@/lib/store/reset-client-state";

const ACCOUNT_LINKS = [
  { route: ROUTES.PROFILE, icon: User },
  { route: ROUTES.SETTINGS, icon: Settings },
];

const THEME_OPTIONS = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

/**
 * Props for {@link SidebarUserFooter}.
 */
interface SidebarUserFooterProps
  extends React.ComponentProps<typeof SidebarFooter> {
  variant?: "dropdown" | "panel" | "trigger";
  onOpenAccount?: () => void;
}

/** Keeps account actions and theme preferences shared across both sidebar layouts. */
export function SidebarUserFooter({
  variant = "dropdown",
  onOpenAccount,
  ...props
}: SidebarUserFooterProps) {
  const router = useRouter();
  const { data: session } = authClient.useSession();
  const { setOpenMobile } = useSidebar();
  const { theme, setTheme } = useTheme();

  const handleSignOut = async () => {
    try {
      await authClient.signOut();
      resetClientState();
      router.replace(ROUTES.AUTH.LOGIN.path);
    } catch {
      toast.error("Failed to sign out");
    }
  };

  const accountDetails = (
    <>
      <Avatar className="h-8 w-8 rounded-lg">
        <AvatarImage
          src={session?.user?.image || undefined}
          alt={session?.user?.name || ""}
        />
        <AvatarFallback className="rounded-lg">
          {session?.user?.name?.charAt(0).toUpperCase() || "U"}
        </AvatarFallback>
      </Avatar>
      <div className="grid min-w-0 flex-1 text-left text-sm leading-tight">
        <span className="truncate font-semibold">{session?.user?.name}</span>
        <span className="truncate text-xs">{session?.user?.email}</span>
      </div>
    </>
  );

  const repositoryLink = (
    <a
      href={SITE_CONFIG.REPO_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="w-full cursor-pointer"
    >
      <FaGithub className="h-4 w-4" />
      <span>GitHub Repository</span>
    </a>
  );

  if (variant === "trigger") {
    return (
      <SidebarFooter {...props}>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" onClick={onOpenAccount}>
              {accountDetails}
              <Settings className="ml-auto size-4" />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    );
  }

  if (variant === "panel") {
    return (
      <SidebarFooter {...props}>
        <div className="flex items-center gap-2 px-2 py-2">
          {accountDetails}
        </div>
        <SidebarMenu>
          {ACCOUNT_LINKS.map(({ route, icon: Icon }) => (
            <SidebarMenuItem key={route.path}>
              <SidebarMenuButton asChild>
                <Link href={route.path} onClick={() => setOpenMobile(false)}>
                  <Icon />
                  <span>{route.name}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
          <SidebarMenuItem>
            <SidebarMenuButton asChild>{repositoryLink}</SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>

        <fieldset className="min-w-0 px-2 pb-2">
          <legend className="px-0 py-1 text-sm font-medium">Theme</legend>
          <div className="bg-muted grid grid-cols-3 gap-1 rounded-lg p-1">
            {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
              <label key={value} className="min-w-0 cursor-pointer">
                <input
                  className="peer sr-only"
                  type="radio"
                  name="sidebar-theme"
                  value={value}
                  checked={theme === value}
                  onChange={() => setTheme(value)}
                />
                <span className="text-muted-foreground peer-checked:bg-background peer-checked:text-foreground peer-focus-visible:ring-ring flex min-h-11 items-center justify-center gap-1.5 rounded-md text-sm peer-checked:shadow-sm peer-focus-visible:ring-2">
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  {label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={handleSignOut}
              className="text-destructive hover:text-destructive focus:text-destructive"
            >
              <LogOut />
              <span>Log out</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    );
  }

  return (
    <SidebarFooter {...props}>
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton
                size="lg"
                className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              >
                {accountDetails}
                <Settings className="ml-auto size-4" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
              side="right"
              align="end"
              sideOffset={4}
            >
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                  {accountDetails}
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                {ACCOUNT_LINKS.map(({ route, icon: Icon }) => (
                  <DropdownMenuItem key={route.path} asChild>
                    <Link href={route.path} className="w-full cursor-pointer">
                      <Icon className="mr-2 h-4 w-4" />
                      <span>{route.name}</span>
                    </Link>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="cursor-pointer gap-2">
                    <SunMoon className="text-muted-foreground mr-2 h-4 w-4" />
                    <span>Theme</span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={theme}
                      onValueChange={setTheme}
                    >
                      {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
                        <DropdownMenuRadioItem
                          key={value}
                          value={value}
                          className="cursor-pointer"
                        >
                          <Icon className="h-4 w-4" />
                          <span>{label}</span>
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuItem asChild className="[&>svg]:mr-2">
                  {repositoryLink}
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={handleSignOut}
                className="focus:bg-destructive focus:text-destructive-foreground cursor-pointer"
              >
                <LogOut className="mr-2 h-4 w-4" />
                <span>Log out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarFooter>
  );
}
