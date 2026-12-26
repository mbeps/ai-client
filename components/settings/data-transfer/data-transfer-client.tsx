"use client";

import { Download, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
import { useState } from "react";
import { listChats } from "@/actions/chats/list-chats";
import { ExportPanel } from "@/components/settings/data-transfer/export-panel";
import { ImportPanel } from "@/components/settings/data-transfer/import-panel";
import {
  SidebarTabs,
  SidebarTabsContent,
  SidebarTabsList,
} from "@/components/shared/sidebar-tabs";
import { invalidateProviderRegistryCache } from "@/lib/providers/invalidate-provider-registry-cache";
import { useAppStore } from "@/lib/store/use-app-store";
import type { DataTransferSection } from "@/types/schemas/data-transfer/data-transfer";

/**
 * Props for {@link DataTransferClient}.
 */
interface DataTransferClientProps {
  initialCounts: Record<DataTransferSection, number>;
}

/**
 * Client container for `/settings/data` managing Export/Import tabs, busy state,
 * and selective Zustand store refreshes after imports complete.
 */
export function DataTransferClient({ initialCounts }: DataTransferClientProps) {
  const router = useRouter();
  const [tab, setTab] = useQueryState(
    "tab",
    parseAsString.withDefault("export").withOptions({
      shallow: true,
      history: "replace",
    }),
  );
  const [isBusy, setIsBusy] = useState(false);

  const loadUserSettings = useAppStore((s) => s.loadUserSettings);
  const loadProjects = useAppStore((s) => s.loadProjects);
  const loadAgents = useAppStore((s) => s.loadAgents);
  const loadPrompts = useAppStore((s) => s.loadPrompts);
  const loadSkills = useAppStore((s) => s.loadSkills);
  const loadMemories = useAppStore((s) => s.loadMemories);
  const loadMcpServers = useAppStore((s) => s.loadMcpServers);
  const loadWorkflows = useAppStore((s) => s.loadWorkflows);
  const loadChats = useAppStore((s) => s.loadChats);

  const refreshImportedSections = async (sections: DataTransferSection[]) => {
    const selected = new Set(sections);
    const loaders: Promise<unknown>[] = [];

    if (selected.has("settings")) loaders.push(loadUserSettings());
    if (selected.has("providers")) {
      invalidateProviderRegistryCache(undefined, { silent: true });
    }
    if (selected.has("projects")) loaders.push(loadProjects());
    if (selected.has("agents")) loaders.push(loadAgents());
    if (selected.has("prompts")) loaders.push(loadPrompts());
    if (selected.has("skills")) loaders.push(loadSkills());
    if (selected.has("memories")) loaders.push(loadMemories());
    if (selected.has("mcpServers")) loaders.push(loadMcpServers());
    if (selected.has("workflows")) loaders.push(loadWorkflows());
    if (selected.has("chats")) {
      loaders.push(
        listChats().then((res) => {
          if (res.ok) loadChats(res.value, []);
        }),
      );
    }

    await Promise.all(loaders);
    router.refresh();
  };

  return (
    <SidebarTabs value={tab} onValueChange={setTab} className="w-full">
      <SidebarTabsList
        items={[
          {
            value: "export",
            label: "Export",
            icon: <Download className="mr-2 h-4 w-4" />,
          },
          {
            value: "import",
            label: "Import",
            icon: <Upload className="mr-2 h-4 w-4" />,
          },
        ]}
      />

      <SidebarTabsContent value="export" className="w-full flex-1">
        <ExportPanel
          counts={initialCounts}
          isBusy={isBusy}
          onBusyChange={setIsBusy}
        />
      </SidebarTabsContent>

      <SidebarTabsContent value="import" className="w-full flex-1">
        <ImportPanel
          isBusy={isBusy}
          onBusyChange={setIsBusy}
          onImported={refreshImportedSections}
        />
      </SidebarTabsContent>
    </SidebarTabs>
  );
}
