"use client";

import { Download, FileCode, Globe, Settings, Shield } from "lucide-react";
import { notFound, useParams } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
import { useState } from "react";
import { DangerZoneCard } from "@/components/shared/danger-zone-card";
import { PageContainer } from "@/components/shared/page-container";
import {
  SidebarTabs,
  SidebarTabsContent,
  SidebarTabsList,
} from "@/components/shared/sidebar-tabs";
import { EntityDetailSkeleton } from "@/components/skeletons/entity-detail-skeleton";
import { SkillDetailsTab } from "@/components/skill/skill-details-tab";
import { SkillEditorTab } from "@/components/skill/skill-editor-tab";
import { SkillExportTab } from "@/components/skill/skill-export-tab";
import { SkillScopeTab } from "@/components/skill/skill-scope-tab";
import { useSkillEditor } from "@/components/skill/use-skill-editor";
import { useEntityDetailRefresh } from "@/hooks/use-entity-detail-refresh";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { exportEntityToJson } from "@/lib/data-transfer/export-entity";
import { useAppStore } from "@/lib/store/use-app-store";
import type { Skill } from "@/types/skill/skill";

/**
 * Renders the skill detail page content component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function SkillDetailPageContent({
  skillId,
  skill,
}: {
  skillId: string;
  skill: Skill;
}) {
  const [tab, setTab] = useQueryState(
    "tab",
    parseAsString.withDefault("details").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  const {
    form,
    setForm,
    directory,
    savingSettings,
    deleting,
    exporting,
    handleSave,
    handleDelete,
    handleExport,
  } = useSkillEditor(skillId, skill);

  const [exportingJson, setExportingJson] = useState(false);

  const handleExportJson = async () => {
    setExportingJson(true);
    try {
      await exportEntityToJson(
        { sections: ["skills"], filters: { skillIds: [skillId] } },
        "skill",
        form.displayName || form.name,
      );
    } finally {
      setExportingJson(false);
    }
  };

  return (
    <PageContainer variant="default" className="space-y-6">
      <SidebarTabs value={tab} onValueChange={setTab} className="w-full">
        <SidebarTabsList
          items={[
            {
              value: "details",
              label: "Details",
              icon: <Settings className="mr-2 h-4 w-4" />,
            },
            {
              value: "editor",
              label: "Editor",
              icon: <FileCode className="mr-2 h-4 w-4" />,
            },
            {
              value: "scope",
              label: "Scope",
              icon: <Globe className="mr-2 h-4 w-4" />,
            },
            {
              value: "export",
              label: "Export",
              icon: <Download className="mr-2 h-4 w-4" />,
            },
            {
              value: "danger",
              label: "Danger Zone",
              icon: <Shield className="mr-2 h-4 w-4" />,
            },
          ]}
        />

        <SidebarTabsContent value="details" className="w-full flex-1 space-y-6">
          <SkillDetailsTab
            displayName={form.displayName}
            onDisplayNameChange={(val) =>
              setForm((prev) => ({ ...prev, displayName: val }))
            }
            name={form.name}
            onNameChange={(val) => setForm((prev) => ({ ...prev, name: val }))}
            description={form.description}
            onDescriptionChange={(val) =>
              setForm((prev) => ({ ...prev, description: val }))
            }
            enabled={form.enabled}
            onEnabledChange={(val) =>
              setForm((prev) => ({ ...prev, enabled: val }))
            }
            onSave={() => handleSave()}
            isSaving={savingSettings}
          />
        </SidebarTabsContent>

        <SidebarTabsContent value="editor" className="w-full flex-1 space-y-6">
          <SkillEditorTab
            files={directory.files}
            selectedFilePath={directory.selectedFilePath}
            onSelectFile={directory.setSelectedFilePath}
            activeContent={directory.activeContent}
            onChangeContent={directory.handleContentChange}
            onCreateFile={directory.handleCreateFile}
            onCreateFolder={directory.handleCreateFolder}
            onRenameFile={directory.handleRenameFile}
            onDeleteFile={directory.handleDeleteFile}
            onRenameFolder={directory.handleRenameFolder}
            onDeleteFolder={directory.handleDeleteFolder}
            onMoveFile={directory.handleMoveFile}
            emptyFolders={directory.emptyFolders}
            fileToMove={directory.fileToMove}
            onClearFileToMove={() => directory.setFileToMove(null)}
            onRequestMoveFile={directory.setFileToMove}
            fileToRename={directory.fileToRename}
            onClearFileToRename={() => directory.setFileToRename(null)}
            onRequestRenameFile={directory.setFileToRename}
            isSkillMd={directory.isSkillMd}
            onSave={() => handleSave()}
            isSaving={savingSettings}
          />
        </SidebarTabsContent>

        <SidebarTabsContent value="scope" className="w-full flex-1">
          <SkillScopeTab
            projectIds={form.projectIds}
            onProjectIdsChange={(ids) =>
              setForm((prev) => ({ ...prev, projectIds: ids }))
            }
            agentIds={form.agentIds}
            onAgentIdsChange={(ids) =>
              setForm((prev) => ({ ...prev, agentIds: ids }))
            }
            onSave={() => handleSave()}
            isSaving={savingSettings}
          />
        </SidebarTabsContent>

        <SidebarTabsContent value="export" className="w-full flex-1">
          <SkillExportTab
            onExport={handleExport}
            isExporting={exporting}
            onExportJson={handleExportJson}
            isExportingJson={exportingJson}
            skillName={form.displayName || form.name}
          />
        </SidebarTabsContent>

        <SidebarTabsContent value="danger" className="w-full flex-1">
          <DangerZoneCard
            description="Irreversible actions for this agent skill."
            consequences="Deleting this skill will permanently remove it from your skills library. This action cannot be undone."
            confirmTitle={`Delete "${form.displayName || form.name}"?`}
            confirmDescription="This will permanently delete the agent skill. This cannot be undone."
            onDelete={handleDelete}
            isDeleting={deleting}
          />
        </SidebarTabsContent>
      </SidebarTabs>
    </PageContainer>
  );
}

/**
 * Skill editor page — view, edit, configure, and manage directory hierarchy for an Agent Skill.
 *
 * @author Maruf Bepary
 */
export default function SkillDetailPage() {
  const params = useParams();
  const skillId = params.id as string;
  if (skillId === "new") notFound();

  const { isLoading: hydrationLoading } = useResourceHydration([
    "projects",
    "agents",
    "skills",
  ]);

  const skills = useAppStore((state) => state.skills);
  const loadSkills = useAppStore((state) => state.loadSkills);
  const skill = skills.find((s) => s.id === skillId);
  const isWaitingForRefresh = useEntityDetailRefresh({
    id: skillId,
    hasEntity: Boolean(skill),
    isHydrating: hydrationLoading,
    refresh: loadSkills,
    resourceKey: "skills",
  });

  if (!skill) {
    if (hydrationLoading || isWaitingForRefresh) {
      return <EntityDetailSkeleton />;
    }
    notFound();
  }

  return <SkillDetailPageContent skillId={skillId} skill={skill} />;
}
