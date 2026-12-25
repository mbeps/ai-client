"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  Command,
  Download,
  FileText,
  Globe,
  Settings,
  Shield,
  Users,
} from "lucide-react";
import { notFound, useParams, useRouter } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { deletePrompt } from "@/actions/prompts/delete-prompt";
import { updatePrompt } from "@/actions/prompts/update-prompt";
import { PageHeader } from "@/components/page-header";
import { PromptContentTab } from "@/components/prompt/prompt-content-tab";
import { PromptDetailsTab } from "@/components/prompt/prompt-details-tab";
import { PromptExportTab } from "@/components/prompt/prompt-export-tab";
import { promptFormSchema } from "@/components/prompt/prompt-form";
import { PromptScopeTab } from "@/components/prompt/prompt-scope-tab";
import { DangerZoneCard } from "@/components/shared/danger-zone-card";
import { PageContainer } from "@/components/shared/page-container";
import {
  SidebarTabs,
  SidebarTabsContent,
  SidebarTabsList,
} from "@/components/shared/sidebar-tabs";
import { SharedByBadge } from "@/components/sharing/shared-by-badge";
import { SharedResourceBanner } from "@/components/sharing/shared-resource-banner";
import { SharingPanel } from "@/components/sharing/sharing-panel";
import { EntityDetailSkeleton } from "@/components/skeletons/entity-detail-skeleton";
import { Form } from "@/components/ui/form";
import { PROMPTS } from "@/config/prompts";
import { ROUTES } from "@/config/routes";
import { useEntityDetailRefresh } from "@/hooks/use-entity-detail-refresh";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { can } from "@/lib/permissions/can";
import { useAppStore } from "@/lib/store/use-app-store";
import type { PromptFormValues } from "@/types/components/prompt/prompt-form";

/**
 * Prompt editor page — client component for viewing and editing a single prompt.
 * Route parameter: `[id]` — Unique prompt identifier.
 * Features: tabs for prompt details, content, scope, and danger zone.
 * Shows 404 if prompt not found.
 *
 * @author Maruf Bepary
 * @see PromptsPage for parent prompts list
 */
export default function PromptDetailPage() {
  const params = useParams();
  const router = useRouter();
  const promptId = params.id as string;
  if (promptId === "new") notFound();

  const [tab, setTab] = useQueryState(
    "tab",
    parseAsString.withDefault("details").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  const prompts = useAppStore((state) => state.prompts);
  const prompt = prompts.find((p) => p.id === promptId);
  const loadPrompts = useAppStore((state) => state.loadPrompts);

  const { isLoading: hydrationLoading } = useResourceHydration([
    "projects",
    "agents",
    "prompts",
  ]);
  const isWaitingForRefresh = useEntityDetailRefresh({
    id: promptId,
    hasEntity: Boolean(prompt),
    isHydrating: hydrationLoading,
    refresh: loadPrompts,
    resourceKey: "prompts",
  });

  const [savingSettings, setSavingSettings] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const form = useForm<PromptFormValues>({
    resolver: zodResolver(promptFormSchema),
    defaultValues: {
      title: "",
      shortcut: "",
      content: "",
      projectIds: [],
      agentIds: [],
    },
  });

  const syncedPromptIdRef = useRef<string | undefined>(undefined);
  const { isDirty } = form.formState;

  // Sync form state when prompt is available or changes, without clobbering unsaved edits
  useEffect(() => {
    if (!prompt) return;
    const isDifferentPrompt = syncedPromptIdRef.current !== prompt.id;
    if (isDifferentPrompt || !isDirty) {
      syncedPromptIdRef.current = prompt.id;
      form.reset({
        title: prompt.title,
        shortcut: prompt.shortcut,
        content: prompt.content,
        projectIds: prompt.projectIds ?? [],
        agentIds: prompt.agentIds ?? [],
      });
    }
  }, [prompt, form, isDirty]);

  if (!prompt) {
    if (hydrationLoading || isWaitingForRefresh) {
      return <EntityDetailSkeleton />;
    }
    notFound();
  }

  const role = prompt.access?.role ?? "owner";
  const isOwner = role === "owner";
  const canUpdate = can(role, "prompt", "update");
  const activeTab =
    !isOwner &&
    (tab === "scope" ||
      tab === "export" ||
      tab === "sharing" ||
      tab === "danger")
      ? "details"
      : tab;

  const handleSave = async (values: PromptFormValues) => {
    setSavingSettings(true);
    try {
      const trimmedValues = {
        title: values.title.trim(),
        shortcut: values.shortcut.trim(),
        content: values.content.trim(),
        projectIds: values.projectIds,
        agentIds: values.agentIds,
      };
      const payload = isOwner
        ? trimmedValues
        : {
            title: trimmedValues.title,
            shortcut: trimmedValues.shortcut,
            content: trimmedValues.content,
          };
      const res = await updatePrompt(promptId, payload);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to save prompt");
        return;
      }
      await loadPrompts();
      form.reset(trimmedValues);
      toast.success("Prompt saved");
      router.refresh();
    } catch {
      toast.error("Failed to save prompt");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const res = await deletePrompt(promptId);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to delete prompt");
        setDeleting(false);
        return;
      }
      toast.success("Prompt deleted");
      await loadPrompts();
      router.refresh();
      router.push(ROUTES.SETTINGS.PROMPTS.path);
    } catch {
      toast.error("Failed to delete prompt");
      setDeleting(false);
    }
  };

  return (
    <PageContainer variant="default">
      <PageHeader
        icon={<Command className="text-primary h-8 w-8" />}
        title={prompt.title}
        description={`Edit shortcut: ${prompt.shortcut}`}
        action={!isOwner ? <SharedByBadge access={prompt.access} /> : undefined}
      />

      {!isOwner && prompt.access && (
        <div className="mt-4">
          <SharedResourceBanner
            kind="prompt"
            id={prompt.id}
            access={prompt.access}
            onLeft={() => {
              void loadPrompts();
              router.push(ROUTES.SETTINGS.PROMPTS.path);
            }}
          />
        </div>
      )}

      <Form {...form}>
        <SidebarTabs
          value={activeTab}
          onValueChange={setTab}
          className="mt-6 w-full"
        >
          <SidebarTabsList
            items={[
              {
                value: "details",
                label: "Details",
                icon: <Settings className="mr-2 h-4 w-4" />,
              },
              {
                value: "content",
                label: "Prompt",
                icon: <FileText className="mr-2 h-4 w-4" />,
              },
              ...(isOwner
                ? [
                    {
                      value: "scope",
                      label: "Scope",
                      icon: <Globe className="mr-2 h-4 w-4" />,
                    },
                    {
                      value: "sharing",
                      label: "Sharing",
                      icon: <Users className="mr-2 h-4 w-4" />,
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
                  ]
                : []),
            ]}
          />

          <SidebarTabsContent value="details">
            <form
              onSubmit={form.handleSubmit(handleSave, () =>
                toast.error("Please check the prompt fields on each tab"),
              )}
            >
              <PromptDetailsTab
                form={form}
                isSubmitting={savingSettings}
                disabled={!canUpdate}
              />
            </form>
          </SidebarTabsContent>

          <SidebarTabsContent value="content">
            <form
              onSubmit={form.handleSubmit(handleSave, () =>
                toast.error("Please check the prompt fields on each tab"),
              )}
            >
              <PromptContentTab
                form={form}
                placeholderContent={
                  PROMPTS.UI.EXAMPLES.PROMPT_CONTENT_PLACEHOLDER_EDIT
                }
                isSubmitting={savingSettings}
                disabled={!canUpdate}
              />
            </form>
          </SidebarTabsContent>

          {isOwner && (
            <SidebarTabsContent value="scope">
              <form
                onSubmit={form.handleSubmit(handleSave, () =>
                  toast.error("Please check the prompt fields on each tab"),
                )}
              >
                <PromptScopeTab form={form} isSubmitting={savingSettings} />
              </form>
            </SidebarTabsContent>
          )}

          {isOwner && (
            <SidebarTabsContent value="sharing">
              <SharingPanel kind="prompt" id={prompt.id} />
            </SidebarTabsContent>
          )}

          {isOwner && (
            <SidebarTabsContent value="export">
              <PromptExportTab
                promptId={prompt.id}
                promptTitle={prompt.title}
              />
            </SidebarTabsContent>
          )}

          {isOwner && (
            <SidebarTabsContent value="danger">
              <DangerZoneCard
                description="Irreversible actions for this prompt."
                consequences="Deleting this prompt will permanently remove it from your shortcuts. This action cannot be undone."
                confirmTitle={`Delete "${prompt.title}"?`}
                confirmDescription="This will permanently delete the prompt shortcut. This cannot be undone."
                onDelete={handleDelete}
                isDeleting={deleting}
              />
            </SidebarTabsContent>
          )}
        </SidebarTabs>
      </Form>
    </PageContainer>
  );
}
