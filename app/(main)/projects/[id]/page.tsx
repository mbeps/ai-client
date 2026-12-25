"use client";

import {
  Brain,
  BrainCircuit,
  FileText,
  FolderKanban,
  Library,
  MessageSquare,
  MessageSquarePlus,
  Network,
  Settings,
  Shield,
  Users,
  Wrench,
} from "lucide-react";
import { notFound, useParams, useRouter } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
import {
  type ComponentProps,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { listChats } from "@/actions/chats/list-chats";
import { deleteProject } from "@/actions/projects/delete-project";
import { ProjectKnowledgebaseTab } from "@/components/project/project-knowledgebase-tab";
import { ProjectMemoryTab } from "@/components/project/project-memory-tab";
import { ProjectPromptTab } from "@/components/project/project-prompt-tab";
import { ProjectSettingsTab } from "@/components/project/project-settings-tab";
import { useProjectEditor } from "@/components/project/use-project-editor";
import { DangerZoneCard } from "@/components/shared/danger-zone-card";
import { EntityChatsTab } from "@/components/shared/entity-chats-tab";
import { EntityDetailHeader } from "@/components/shared/entity-detail-header";
import { PageContainer } from "@/components/shared/page-container";
import {
  SidebarTabs,
  SidebarTabsContent,
  SidebarTabsList,
} from "@/components/shared/sidebar-tabs";
import { SkillsConfigTab } from "@/components/shared/skills-config-tab";
import { SubagentsConfigTab } from "@/components/shared/subagents-config-tab";
import { ToolsConfigTab } from "@/components/shared/tools-config-tab";
import { SharedResourceBanner } from "@/components/sharing/shared-resource-banner";
import { SharingPanel } from "@/components/sharing/sharing-panel";
import { EntityDetailSkeleton } from "@/components/skeletons/entity-detail-skeleton";
import { ROUTES } from "@/config/routes";
import { useCreateChat } from "@/hooks/chat/use-create-chat";
import { useEntityDetailRefresh } from "@/hooks/use-entity-detail-refresh";
import { useKnowledgebases } from "@/hooks/use-knowledgebases";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { can } from "@/lib/permissions/can";
import { sortByUpdatedAt } from "@/lib/sort-by-updated-at";
import { useAppStore } from "@/lib/store/use-app-store";
import { toggleSetItem } from "@/lib/toggle-set-item";

/**
 * Custom hook that provides use project deletion functionality.
 *
 * @param projectId - Project identifier
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
function useProjectDeletion(projectId: string) {
  const router = useRouter();
  const loadProjects = useAppStore((state) => state.loadProjects);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const res = await deleteProject(projectId);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to delete project");
        setDeleting(false);
        return;
      }
      toast.success("Project deleted");
      await loadProjects();
      router.refresh();
      router.push(ROUTES.PROJECTS.path);
    } catch {
      toast.error("Failed to delete project");
      setDeleting(false);
    }
  };

  return {
    deleting,
    handleDelete,
  };
}

/**
 * Custom hook that provides use project chats functionality.
 *
 * @param projectId - Project identifier
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
function useProjectChats(projectId: string) {
  const allChats = useAppStore((state) => state.chats);
  const loadChats = useAppStore((state) => state.loadChats);
  const createNewChat = useCreateChat();
  const [searchQuery, setSearchQuery] = useQueryState(
    "q",
    parseAsString.withDefault("").withOptions({
      shallow: true,
      history: "replace",
    }),
  );
  const hasFetchedRef = useRef(false);
  const hasAnyChats = Object.keys(allChats).length > 0;

  const chats = useMemo(() => {
    return Object.values(allChats).filter((c) => c.projectId === projectId);
  }, [allChats, projectId]);

  // Load chats once on mount only when global chat store is empty
  useEffect(() => {
    if (!hasAnyChats && !hasFetchedRef.current) {
      hasFetchedRef.current = true;
      listChats().then((res) => {
        if (res.ok) loadChats(res.value, []);
      });
    }
  }, [hasAnyChats, loadChats]);

  const filteredChats = useMemo(() => {
    return sortByUpdatedAt(
      chats.filter((chat) =>
        chat.title.toLowerCase().includes(searchQuery.toLowerCase()),
      ),
    );
  }, [chats, searchQuery]);

  const handleNewChat = () => createNewChat("New Chat", projectId);

  return {
    searchQuery,
    setSearchQuery,
    filteredChats,
    handleNewChat,
  };
}

/**
 * Represents project page tabs props.
 *
 * @author Maruf Bepary
 */
type ProjectPageTabsProps = {
  projectId: string;
  projectName: string;
  isOwner: boolean;
  canUpdate: boolean;
  tab: string;
  onTabChange: (tab: string) => void;
  projectChats: ReturnType<typeof useProjectChats>;
  normalizedKnowledgebases: ComponentProps<
    typeof ProjectKnowledgebaseTab
  >["knowledgebases"];
  editor: ReturnType<typeof useProjectEditor>;
  mcpServers: ComponentProps<typeof ToolsConfigTab>["mcpServers"];
  skills: ComponentProps<typeof SkillsConfigTab>["skills"];
  deletion: ReturnType<typeof useProjectDeletion>;
};

/**
 * Renders the project page tabs component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function ProjectPageTabs(props: ProjectPageTabsProps) {
  const {
    projectId,
    projectName,
    isOwner,
    canUpdate,
    tab,
    onTabChange,
    projectChats,
    normalizedKnowledgebases,
    editor,
    mcpServers,
    skills,
    deletion,
  } = props;

  const agents = useAppStore((state) => state.agents);
  const tabItems = [
    {
      value: "chats",
      label: "Chats",
      icon: <MessageSquare className="mr-2 h-4 w-4" />,
    },
    ...(isOwner
      ? [
          {
            value: "knowledge",
            label: "Knowledge",
            icon: <Library className="mr-2 h-4 w-4" />,
          },
        ]
      : []),
    {
      value: "memory",
      label: "Memory",
      icon: <Brain className="mr-2 h-4 w-4" />,
    },
    ...(canUpdate
      ? [
          {
            value: "prompt",
            label: "Prompt",
            icon: <FileText className="mr-2 h-4 w-4" />,
          },
          {
            value: "settings",
            label: "Settings",
            icon: <Settings className="mr-2 h-4 w-4" />,
          },
        ]
      : []),
    ...(isOwner
      ? [
          {
            value: "tools",
            label: "Tools",
            icon: <Wrench className="mr-2 h-4 w-4" />,
          },
          {
            value: "skills",
            label: "Skills",
            icon: <BrainCircuit className="mr-2 h-4 w-4" />,
          },
          {
            value: "subagents",
            label: "Subagents",
            icon: <Network className="mr-2 h-4 w-4" />,
          },
          {
            value: "sharing",
            label: "Sharing",
            icon: <Users className="mr-2 h-4 w-4" />,
          },
          {
            value: "danger",
            label: "Danger Zone",
            icon: <Shield className="mr-2 h-4 w-4" />,
          },
        ]
      : []),
  ];
  const resolvedTab = tabItems.some((item) => item.value === tab)
    ? tab
    : "chats";

  return (
    <SidebarTabs
      value={resolvedTab}
      onValueChange={onTabChange}
      className="w-full"
    >
      <SidebarTabsList items={tabItems} />

      <SidebarTabsContent value="chats">
        <EntityChatsTab
          searchQuery={projectChats.searchQuery}
          onSearchQueryChange={projectChats.setSearchQuery}
          filteredChats={projectChats.filteredChats}
          emptyMessage="No chats in this project yet."
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="knowledge">
        <ProjectKnowledgebaseTab
          knowledgebases={normalizedKnowledgebases}
          selectedKbId={editor.form.selectedKbId}
          onSelectKbId={(val) =>
            editor.setForm((prev) => ({ ...prev, selectedKbId: val }))
          }
          onSave={editor.handleSaveKb}
          isSaving={editor.savingKb}
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="memory">
        <ProjectMemoryTab projectId={projectId} />
      </SidebarTabsContent>

      <SidebarTabsContent value="prompt">
        <ProjectPromptTab
          projectId={projectId}
          globalPrompt={editor.form.globalPrompt}
          onGlobalPromptChange={(val) =>
            editor.setForm((prev) => ({ ...prev, globalPrompt: val }))
          }
          promptMode={editor.form.promptMode}
          onPromptModeChange={(val) =>
            editor.setForm((prev) => ({ ...prev, promptMode: val }))
          }
          selectedPromptIds={editor.form.selectedPromptIds}
          onTogglePromptId={editor.onTogglePromptId}
          onSelectPromptIds={editor.onSelectPromptIds}
          onSave={editor.handleSaveSettings}
          isSaving={editor.savingSettings}
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="settings">
        <ProjectSettingsTab
          name={editor.form.name}
          onNameChange={(val) =>
            editor.setForm((prev) => ({ ...prev, name: val }))
          }
          description={editor.form.description}
          onDescriptionChange={(val) =>
            editor.setForm((prev) => ({ ...prev, description: val }))
          }
          memoryEnabled={editor.form.memoryEnabled}
          onMemoryEnabledChange={(val) =>
            editor.setForm((prev) => ({ ...prev, memoryEnabled: val }))
          }
          autoSaveMemory={editor.form.autoSaveMemory}
          onAutoSaveMemoryChange={(val) =>
            editor.setForm((prev) => ({ ...prev, autoSaveMemory: val }))
          }
          onSave={editor.handleSaveSettings}
          isSaving={editor.savingSettings}
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="tools">
        <ToolsConfigTab
          mcpServers={mcpServers}
          selectedTools={editor.form.selectedTools}
          onToggleTool={editor.onToggleTool}
          onBulkSelect={editor.onBulkSelect}
          onSave={editor.handleSaveSettings}
          isSaving={editor.savingSettings}
          description="Select tools and resources that should be enabled by default for all new chats in this project."
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="skills">
        <SkillsConfigTab
          projectId={projectId}
          skillMode={editor.form.skillMode}
          onSkillModeChange={(val) =>
            editor.setForm((prev) => ({ ...prev, skillMode: val }))
          }
          selectedSkillIds={editor.form.selectedSkillIds}
          onToggleSkill={(id) =>
            editor.setForm((prev) => ({
              ...prev,
              selectedSkillIds: toggleSetItem(prev.selectedSkillIds, id),
            }))
          }
          onSelectSkills={(ids) =>
            editor.setForm((prev) => ({ ...prev, selectedSkillIds: ids }))
          }
          skills={skills}
          onSave={editor.handleSaveSkills}
          isSaving={editor.savingSkills}
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="subagents">
        <SubagentsConfigTab
          title="Project Subagents"
          description="Select Leaf Agents and Built-in Agents available for delegation via delegate_task in all chats within this project."
          agents={agents}
          selectedSubagentIds={editor.form.selectedSubagentIds}
          onToggleSubagent={(id) =>
            editor.setForm((prev) => ({
              ...prev,
              selectedSubagentIds: prev.selectedSubagentIds.includes(id)
                ? prev.selectedSubagentIds.filter((s) => s !== id)
                : [...prev.selectedSubagentIds, id],
            }))
          }
          onSave={editor.handleSaveSubagents}
          isSaving={editor.savingSubagents}
        />
      </SidebarTabsContent>

      {isOwner && (
        <SidebarTabsContent value="sharing">
          <SharingPanel kind="project" id={projectId} />
        </SidebarTabsContent>
      )}

      {isOwner && (
        <SidebarTabsContent value="danger">
          <DangerZoneCard
            description="Irreversible actions for this project."
            consequences="Deleting this project will permanently remove it. Chats will be dissociated but not deleted. This action cannot be undone."
            confirmTitle={`Delete "${projectName}"?`}
            confirmDescription="This will permanently delete this project. Associated chats and data will remain accessible. This action cannot be undone."
            onDelete={deletion.handleDelete}
            isDeleting={deletion.deleting}
          />
        </SidebarTabsContent>
      )}
    </SidebarTabs>
  );
}

/**
 * Custom hook that provides use project page resources functionality.
 *
 * @param projectId - Project identifier
 * @returns Hook state and control handlers.
 * @author Maruf Bepary
 */
function useProjectPageResources(projectId: string) {
  const projects = useAppStore((state) => state.projects);
  const loadProjects = useAppStore((state) => state.loadProjects);
  const mcpServers = useAppStore((state) => state.mcpServers);
  const skills = useAppStore((state) => state.skills);
  const { normalizedKnowledgebases } = useKnowledgebases();
  const { isLoading: hydrationLoading } = useResourceHydration([
    "projects",
    "agents",
    "mcpServers",
    "skills",
    "prompts",
    "memories",
  ]);

  const project = projects.find((p) => p.id === projectId);
  const isWaitingForRefresh = useEntityDetailRefresh({
    id: projectId,
    hasEntity: Boolean(project),
    isHydrating: hydrationLoading,
    refresh: loadProjects,
    resourceKey: "projects",
  });
  const isLoading = !project && (hydrationLoading || isWaitingForRefresh);

  return {
    project,
    mcpServers,
    skills,
    normalizedKnowledgebases,
    isLoading,
  };
}

/**
 * Project detail page — client component for viewing and editing project configuration.
 * Route parameter: `[id]` — Unique project identifier.
 * Features: edit name/description/global system prompt, view related chats, delete project, create new chats.
 * Shows 404 if project not found.
 *
 * @author Maruf Bepary
 * @see ProjectChatPage for individual chat within a project
 */
export default function ProjectPage() {
  const params = useParams();
  const projectId = params.id as string;

  if (projectId === "new") {
    notFound();
  }

  const router = useRouter();
  const loadProjects = useAppStore((state) => state.loadProjects);
  const { project, mcpServers, skills, normalizedKnowledgebases, isLoading } =
    useProjectPageResources(projectId);

  const [tab, setTab] = useQueryState(
    "tab",
    parseAsString.withDefault("chats").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  const editor = useProjectEditor(projectId, project);
  const deletion = useProjectDeletion(projectId);
  const projectChats = useProjectChats(projectId);

  if (isLoading) {
    return <EntityDetailSkeleton />;
  }

  if (!project) {
    notFound();
  }

  const role = project.access?.role ?? "owner";
  const isOwner = role === "owner";
  const canUpdate = can(role, "project", "update");
  const canUse = can(role, "project", "use");

  return (
    <PageContainer className="space-y-6">
      <EntityDetailHeader
        icon={<FolderKanban className="text-primary h-8 w-8" />}
        title={project.name}
        description={project.description}
        actionLabel={canUse ? "New Chat" : undefined}
        actionIcon={
          canUse ? <MessageSquarePlus className="h-4 w-4" /> : undefined
        }
        onAction={canUse ? projectChats.handleNewChat : undefined}
      />

      {!isOwner && project.access && (
        <SharedResourceBanner
          kind="project"
          id={projectId}
          access={project.access}
          onLeft={() => {
            void loadProjects();
            router.push(ROUTES.PROJECTS.path);
          }}
        />
      )}

      <ProjectPageTabs
        projectId={projectId}
        projectName={project.name}
        isOwner={isOwner}
        canUpdate={canUpdate}
        tab={tab}
        onTabChange={setTab}
        projectChats={projectChats}
        normalizedKnowledgebases={normalizedKnowledgebases}
        editor={editor}
        mcpServers={mcpServers}
        skills={skills}
        deletion={deletion}
      />
    </PageContainer>
  );
}
