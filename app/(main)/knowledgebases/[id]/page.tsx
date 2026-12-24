"use client";

import { Library, Network, Settings, Shield, Upload } from "lucide-react";
import { notFound, useParams } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
import { useEffect } from "react";
import { DocumentList } from "@/components/knowledgebase/document-list";
import { KbGraphTab } from "@/components/knowledgebase/kb-graph-tab";
import { KbSettingsTab } from "@/components/knowledgebase/kb-settings-tab";
import { KbStatsCards } from "@/components/knowledgebase/kb-stats-cards";
import { UploadDocumentDialog } from "@/components/knowledgebase/upload-document-dialog";
import {
  useKnowledgebasePageState,
  type useKnowledgebaseSettings,
} from "@/components/knowledgebase/use-knowledgebase-page";
import { DangerZoneCard } from "@/components/shared/danger-zone-card";
import { NoModelsAlertBanner } from "@/components/shared/no-models-alert-banner";
import { PageContainer } from "@/components/shared/page-container";
import {
  SidebarTabs,
  SidebarTabsContent,
  SidebarTabsList,
} from "@/components/shared/sidebar-tabs";
import { EntityDetailSkeleton } from "@/components/skeletons/entity-detail-skeleton";
import { Button } from "@/components/ui/button";
import type { RagMode } from "@/types/config/env";
import type { UserModelOption } from "@/types/hooks/use-user-models";
import type { KbDocumentRow } from "@/types/knowledgebase/kb-document-row";
import type { KnowledgebaseRow } from "@/types/knowledgebase/knowledgebase-row";

/**
 * Represents knowledgebase page tabs props.
 *
 * @author Maruf Bepary
 */
type KnowledgebasePageTabsProps = {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  kb: KnowledgebaseRow;
  documents: KbDocumentRow[];
  displayDocuments: KbDocumentRow[];
  onReindex: () => void;
  onOpenUpload: () => void;
  onDocumentDeleted: (id: string) => void;
  isUploadDisabled: boolean;
  settings: ReturnType<typeof useKnowledgebaseSettings>;
  chatModels: UserModelOption[];
  embeddingModelLabel: string;
  globalKbModelLabel?: string;
  onDelete: () => Promise<void> | void;
  isDeleting: boolean;
  ragMode: RagMode;
};

/**
 * Renders the knowledgebase page tabs component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function KnowledgebasePageTabs(props: KnowledgebasePageTabsProps) {
  const {
    activeTab,
    setActiveTab,
    kb,
    documents,
    displayDocuments,
    onReindex,
    onOpenUpload,
    onDocumentDeleted,
    isUploadDisabled,
    settings,
    chatModels,
    embeddingModelLabel,
    globalKbModelLabel,
    onDelete,
    isDeleting,
    ragMode,
  } = props;

  return (
    <SidebarTabs
      value={activeTab}
      onValueChange={setActiveTab}
      className="w-full"
    >
      <SidebarTabsList
        items={[
          {
            value: "documents",
            label: "Documents",
            icon: <Library className="mr-2 h-4 w-4" />,
          },
          ...(ragMode !== "vector"
            ? [
                {
                  value: "graph",
                  label: "Graph",
                  icon: <Network className="mr-2 h-4 w-4" />,
                },
              ]
            : []),
          {
            value: "settings",
            label: "Settings",
            icon: <Settings className="mr-2 h-4 w-4" />,
          },
          {
            value: "danger",
            label: "Danger Zone",
            icon: <Shield className="mr-2 h-4 w-4" />,
          },
        ]}
      />

      <SidebarTabsContent value="documents" className="space-y-4">
        <KbStatsCards kb={kb} documents={documents} onReindex={onReindex} />

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Documents</h2>
            <Button
              size="sm"
              onClick={onOpenUpload}
              className="h-8 px-3 text-xs"
              disabled={isUploadDisabled}
            >
              <Upload className="mr-2 h-3.5 w-3.5" />
              Upload
            </Button>
          </div>
          <DocumentList
            documents={displayDocuments}
            onDeleted={onDocumentDeleted}
          />
        </div>
      </SidebarTabsContent>

      {ragMode !== "vector" && (
        <SidebarTabsContent value="graph" className="w-full min-w-0 flex-1">
          <KbGraphTab kbId={kb.id} />
        </SidebarTabsContent>
      )}

      <SidebarTabsContent value="settings">
        <KbSettingsTab
          name={settings.name}
          onNameChange={settings.setName}
          description={settings.description}
          onDescriptionChange={settings.setDescription}
          metadataModelId={settings.metadataModelId}
          onMetadataModelChange={settings.setMetadataModelId}
          chatModels={chatModels}
          globalKbModelLabel={globalKbModelLabel}
          onSave={settings.handleSaveSettings}
          isSaving={settings.isSaving}
          embeddingModelLabel={embeddingModelLabel}
          kb={kb}
          onReindex={onReindex}
          ragMode={ragMode}
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="danger">
        <DangerZoneCard
          description="Once you delete a knowledge base, there is no going back. Please be certain."
          consequences="Deleting this knowledge base will permanently remove all associated documents and vector embeddings from our system."
          confirmTitle="Delete Knowledgebase"
          confirmDescription={`Are you sure you want to delete "${kb.name}"? This cannot be undone.`}
          onDelete={onDelete}
          isDeleting={isDeleting}
        />
      </SidebarTabsContent>
    </SidebarTabs>
  );
}

/**
 * Renders the knowledgebase header component.
 *
 * @param props - Component properties.
 * @returns The rendered JSX element.
 * @author Maruf Bepary
 */
function KnowledgebaseHeader({ kb }: { kb: KnowledgebaseRow }) {
  return (
    <div className="flex flex-col gap-1">
      <h1 className="text-2xl font-bold">{kb.name}</h1>
      {kb.description ? (
        <p className="text-muted-foreground">{kb.description}</p>
      ) : null}
    </div>
  );
}

/**
 * Knowledgebase detail page: Upload documents and manage embeddings.
 *
 * Route: /knowledgebases/[id]. Displays KB metadata, lists documents with upload UI,
 * and provides reindexing/deletion controls. Uses SidebarTabs for Overview/Documents/Settings.
 * Handles document upload, embedding status tracking, and KB lifecycle management.
 *
 * @author Maruf Bepary
 */
export default function KnowledgebasePage() {
  const params = useParams();
  const kbId = params.id as string;

  if (kbId === "new") {
    notFound();
  }

  const [activeTab, setActiveTab] = useQueryState(
    "tab",
    parseAsString.withDefault("documents").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  const state = useKnowledgebasePageState(kbId);
  const resolvedTab =
    state.ragMode === "vector" && activeTab === "graph"
      ? "documents"
      : activeTab;

  useEffect(() => {
    if (state.ragMode === "vector" && activeTab === "graph") {
      void setActiveTab("documents");
    }
  }, [state.ragMode, activeTab, setActiveTab]);

  if (state.isLoading) {
    return <EntityDetailSkeleton />;
  }

  if (!state.kb) {
    notFound();
  }

  return (
    <PageContainer variant="default" className="space-y-6">
      <KnowledgebaseHeader kb={state.kb} />

      {state.hasNoModels ? (
        <NoModelsAlertBanner message="No embedding models configured. Please set up a provider with embedding support to upload documents." />
      ) : null}

      <KnowledgebasePageTabs
        activeTab={resolvedTab}
        setActiveTab={setActiveTab}
        kb={state.kb}
        documents={state.docs.documents}
        displayDocuments={state.docs.displayDocuments}
        onReindex={state.handleReindex}
        onOpenUpload={() => state.docs.setShowUpload(true)}
        onDocumentDeleted={state.docs.handleDeleted}
        isUploadDisabled={state.isUploadDisabled}
        settings={state.settings}
        chatModels={state.chatModels}
        embeddingModelLabel={state.embeddingModelLabel}
        globalKbModelLabel={state.globalKbModelLabel}
        onDelete={state.deletion.handleDelete}
        isDeleting={state.deletion.isDeleting}
        ragMode={state.ragMode}
      />

      <UploadDocumentDialog
        open={state.docs.showUpload}
        onOpenChange={state.docs.setShowUpload}
        onUpload={state.docs.handleUploadFile}
        ragMode={state.ragMode}
      />
    </PageContainer>
  );
}
