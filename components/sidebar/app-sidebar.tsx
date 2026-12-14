"use client";

import {
  Activity,
  Bot,
  ChevronRight,
  Database,
  FolderOpen,
  Languages,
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
import { SidebarUserFooter } from "@/components/sidebar/sidebar-user-footer";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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

/**
 * Main application sidebar for authenticated routes.
 * Renders the "New Chat" button, navigation sections (Projects, Assistants, Knowledgebases),
 * up to 9 recent chats (sorted by `updatedAt` from Zustand store), and user footer with avatar dropdown.
 * Fetches chat history on mount via `listChats()` and handles optimistic UI with Zustand.
 *
 * @see ChatActionMenu for per-chat action menu (rename, move, delete)
 * @see useCreateChat for new chat initialization
 * @see useAppStore for chat state management
 * @see SidebarUserFooter for the user profile footer and action dropdown
 */
export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { isMobile, setOpenMobile } = useSidebar();
  const recentChats = useAppStore(
    useShallow((state) =>
      sortByUpdatedAt(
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

  return (
    <Sidebar {...props}>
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

      <SidebarContent>
        {/* Navigation */}
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                tooltip="Projects"
                isActive={pathname.startsWith(ROUTES.PROJECTS.path)}
              >
                <Link href={ROUTES.PROJECTS.path} onClick={closeMobileSidebar}>
                  <FolderOpen className="h-4 w-4" />
                  <span>Projects</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                tooltip="Agents"
                isActive={pathname.startsWith(ROUTES.AGENTS.path)}
              >
                <Link href={ROUTES.AGENTS.path} onClick={closeMobileSidebar}>
                  <Bot className="h-4 w-4" />
                  <span>Agents</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                tooltip="Knowledgebases"
                isActive={pathname.startsWith(ROUTES.KNOWLEDGEBASES.path)}
              >
                <Link
                  href={ROUTES.KNOWLEDGEBASES.path}
                  onClick={closeMobileSidebar}
                >
                  <Database className="h-4 w-4" />
                  <span>Knowledgebases</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <SidebarMenuButton
                    tooltip="Workflows"
                    className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                    isActive={
                      pathname.startsWith(ROUTES.WORKFLOWS.TRANSLATION.path) ||
                      pathname.startsWith(ROUTES.WORKFLOWS.AUTOMATIONS.path)
                    }
                  >
                    <Workflow className="h-4 w-4" />
                    <span>Workflows</span>
                    <ChevronRight className="ml-auto h-4 w-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90 data-[state=open]:rotate-90" />
                  </SidebarMenuButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  className="w-56 rounded-lg"
                  side={isMobile ? "bottom" : "right"}
                  align={isMobile ? "end" : "start"}
                  sideOffset={4}
                >
                  <DropdownMenuItem asChild>
                    <Link
                      href={ROUTES.WORKFLOWS.TRANSLATION.path}
                      className="cursor-pointer"
                      onClick={closeMobileSidebar}
                    >
                      <Languages className="mr-2 h-4 w-4 text-blue-500" />
                      <span>{ROUTES.WORKFLOWS.TRANSLATION.name}</span>
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link
                      href={ROUTES.WORKFLOWS.AUTOMATIONS.path}
                      className="cursor-pointer"
                      onClick={closeMobileSidebar}
                    >
                      <Workflow className="mr-2 h-4 w-4 text-amber-500" />
                      <span>{ROUTES.WORKFLOWS.AUTOMATIONS.name}</span>
                      <Badge
                        variant="outline"
                        className="ml-auto border-amber-500/30 bg-amber-500/10 px-1.5 py-0 font-mono text-[10px] font-semibold tracking-wider text-amber-700 uppercase dark:text-amber-300"
                      >
                        BETA
                      </Badge>
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </SidebarMenuItem>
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

        <SidebarSeparator />

        {/* Recent Chats */}
        <SidebarGroup>
          <SidebarGroupLabel asChild>
            <Link
              href={ROUTES.CHATS.path}
              className="hover:text-primary flex w-full cursor-pointer items-center"
              onClick={closeMobileSidebar}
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
                      <Link href={href} onClick={closeMobileSidebar}>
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
                  <Link href={ROUTES.CHATS.path} onClick={closeMobileSidebar}>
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
  );
}
