"use client";

import {
  Activity,
  Bot,
  ChevronRight,
  Database,
  FolderOpen,
  MessageSquare,
  MessageSquarePlus,
  MoreHorizontal,
  Search,
  Workflow,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import { useShallow } from "zustand/react/shallow";
import { listChats } from "@/actions/chats/list-chats";
import { ChatOptions } from "@/components/chat/chat-options";
import { AppSidebarDrawer } from "@/components/sidebar/app-sidebar-drawer";
import { SidebarUserFooter } from "@/components/sidebar/sidebar-user-footer";
import { SidebarWorkflows } from "@/components/sidebar/sidebar-workflows";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ROUTES } from "@/config/routes";
import { sortByUpdatedAt } from "@/lib/sort-by-updated-at";
import { getHydrationEpoch } from "@/lib/store/hydrated-resources";
import { useAppStore } from "@/lib/store/use-app-store";
import { useChatToolsStore } from "@/lib/store/use-chat-tools-store";
import { cn } from "@/lib/utils";

const PRIMARY_NAVIGATION = [
  { route: ROUTES.PROJECTS, icon: FolderOpen },
  { route: ROUTES.AGENTS, icon: Bot },
  {
    route: { path: ROUTES.KNOWLEDGEBASES.path, name: "Knowledgebases" },
    icon: Database,
  },
];

/** The main drawer replaces the desktop recents and flyouts, not their destinations. */
export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { isMobile, setOpenMobile } = useSidebar();
  const recentChats = useAppStore(
    useShallow((state) =>
      isMobile
        ? []
        : sortByUpdatedAt(
            Object.values(state.chats).filter(
              (chat) => !chat.projectId && !chat.workflowId,
            ),
          ).slice(0, 9),
    ),
  );
  const loadChats = useAppStore((state) => state.loadChats);
  const pathname = usePathname();
  const [isChatsCollapsed, setIsChatsCollapsed] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    const epoch = getHydrationEpoch();

    listChats()
      .then((res) => {
        if (cancelled || epoch !== getHydrationEpoch()) return;
        if (res.ok) {
          loadChats(res.value, []);
        }
      })
      .catch(() => {
        // silently ignore — sidebar will show empty state
      });

    return () => {
      cancelled = true;
    };
  }, [loadChats]);

  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };

  const handleNewChat = () => {
    useChatToolsStore.getState().resetDraftChat();
    closeMobileSidebar();
  };

  const header = (
    <SidebarHeader>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton
            asChild
            tooltip="New Chat"
            className="h-10 font-semibold"
          >
            <Link href={ROUTES.HOME.path} onClick={handleNewChat}>
              <MessageSquarePlus className="h-4 w-4" />
              New Chat
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton
            asChild
            tooltip="Search"
            isActive={pathname === ROUTES.SEARCH.path}
          >
            <Link href={ROUTES.SEARCH.path} onClick={closeMobileSidebar}>
              <Search className="h-4 w-4" />
              Search
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarHeader>
  );

  const navigation = (openWorkflows?: () => void) => (
    <SidebarGroup>
      <SidebarMenu>
        {(isMobile
          ? [
              { route: ROUTES.CHATS, icon: MessageSquare },
              ...PRIMARY_NAVIGATION,
            ]
          : PRIMARY_NAVIGATION
        ).map(({ route, icon: Icon }) => (
          <SidebarMenuItem key={route.path}>
            <SidebarMenuButton
              asChild
              tooltip={route.name}
              isActive={pathname.startsWith(route.path)}
            >
              <Link href={route.path} onClick={closeMobileSidebar}>
                <Icon className="h-4 w-4" />
                <span>{route.name}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
        {isMobile ? (
          <SidebarMenuItem>
            <SidebarMenuButton onClick={openWorkflows}>
              <Workflow />
              <span>Workflows</span>
              <ChevronRight className="ml-auto" />
            </SidebarMenuButton>
          </SidebarMenuItem>
        ) : (
          <SidebarWorkflows />
        )}
        <SidebarMenuItem>
          <SidebarMenuButton
            asChild
            tooltip="Running Jobs"
            isActive={pathname.startsWith(ROUTES.JOBS.path)}
          >
            <Link href={ROUTES.JOBS.path} onClick={closeMobileSidebar}>
              <Activity className="h-4 w-4" />
              <span>Running Jobs</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
  );

  return (
    <>
      <AppSidebarDrawer>
        {(openWorkflows) => (
          <>
            {header}
            {navigation(openWorkflows)}
          </>
        )}
      </AppSidebarDrawer>

      {!isMobile && (
        <Sidebar {...props}>
          {header}
          <SidebarContent>
            {navigation()}

            <SidebarSeparator />

            {/* Recent Chats */}
            <SidebarGroup>
              <SidebarGroupLabel asChild>
                <Link
                  href={ROUTES.CHATS.path}
                  className="hover:text-primary flex w-full cursor-pointer items-center"
                >
                  Recent Chats
                </Link>
              </SidebarGroupLabel>
              <Tooltip>
                <TooltipTrigger asChild>
                  <SidebarGroupAction
                    onClick={() => setIsChatsCollapsed(!isChatsCollapsed)}
                    aria-label={isChatsCollapsed ? "Expand" : "Collapse"}
                  >
                    <ChevronRight
                      className={cn(
                        "transition-transform duration-200",
                        !isChatsCollapsed && "rotate-90",
                      )}
                    />
                  </SidebarGroupAction>
                </TooltipTrigger>
                <TooltipContent>
                  {isChatsCollapsed ? "Expand" : "Collapse"}
                </TooltipContent>
              </Tooltip>
              {!isChatsCollapsed && (
                <SidebarMenu>
                  {recentChats.map((chat) => {
                    const href = chat.agentId
                      ? ROUTES.AGENTS.chat(chat.agentId, chat.id)
                      : ROUTES.CHATS.detail(chat.id);
                    const isChatActive = pathname === href;
                    return (
                      <SidebarMenuItem key={chat.id}>
                        <SidebarMenuButton
                          asChild
                          tooltip={chat.title}
                          isActive={isChatActive}
                        >
                          <Link href={href}>
                            <MessageSquare className="h-4 w-4" />
                            <span className="truncate">{chat.title}</span>
                          </Link>
                        </SidebarMenuButton>
                        <ChatOptions
                          chat={chat}
                          redirectPath={isChatActive ? ROUTES.CHATS.path : ""}
                          trigger={
                            <SidebarMenuAction className="lg:opacity-0 lg:group-hover/menu-item:opacity-100">
                              <MoreHorizontal className="h-4 w-4" />
                              <span className="sr-only">More</span>
                            </SidebarMenuAction>
                          }
                        />
                      </SidebarMenuItem>
                    );
                  })}
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      asChild
                      tooltip="See all"
                      isActive={pathname === ROUTES.CHATS.path}
                    >
                      <Link href={ROUTES.CHATS.path}>
                        <MoreHorizontal className="h-4 w-4" />
                        <span>See all</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              )}
            </SidebarGroup>
          </SidebarContent>

          <SidebarUserFooter />

          <SidebarRail />
        </Sidebar>
      )}
    </>
  );
}
