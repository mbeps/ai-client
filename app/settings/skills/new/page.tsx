"use client";

import { BrainCircuit, ChevronLeft, Plus, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { parseAsString, useQueryState } from "nuqs";
import { useState } from "react";
import { toast } from "sonner";
import { createSkill } from "@/actions/skills/create-skill";
import { importSkillFile } from "@/actions/skills/import-skill";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/shared/page-container";
import {
  SidebarTabs,
  SidebarTabsContent,
  SidebarTabsList,
} from "@/components/shared/sidebar-tabs";
import { CreateSkillForm } from "@/components/skill/create-skill-form";
import { SkillBundleUploader } from "@/components/skill/skill-bundle-uploader";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/config/routes";
import { useResourceHydration } from "@/hooks/use-resource-hydration";
import { useAppStore } from "@/lib/store/use-app-store";
import { createSkillSchema } from "@/schemas/skill/skill";
import type { CreateSkillFormValues } from "@/types/components/skill/create-skill-form";

/**
 * Dedicated page for creating or importing Agent Skills.
 * Provides full-page tabs for manual skill authoring and Open Agent Skills package upload.
 *
 * @author Maruf Bepary
 */
export default function NewSkillPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const defaultProjectId = searchParams.get("projectId") || undefined;
  const defaultAssistantId =
    searchParams.get("agentId") || searchParams.get("assistantId") || undefined;
  const loadSkills = useAppStore((state) => state.loadSkills);
  useResourceHydration(["projects", "agents"]);

  const [activeTab, setActiveTab] = useQueryState(
    "tab",
    parseAsString.withDefault("create").withOptions({
      shallow: true,
      history: "replace",
    }),
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const onSubmitManual = async (values: CreateSkillFormValues) => {
    setIsSubmitting(true);
    try {
      const payload = createSkillSchema.parse({
        ...values,
        files: [],
      });

      const res = await createSkill(payload);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to create skill");
        return;
      }
      toast.success("Skill created");
      await loadSkills();
      if (defaultProjectId) {
        router.push(ROUTES.PROJECTS.detail(defaultProjectId));
      } else if (defaultAssistantId) {
        router.push(ROUTES.AGENTS.detail(defaultAssistantId));
      } else {
        router.push(ROUTES.SETTINGS.SKILLS.path);
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to create skill";
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpload = async (selectedFile: File) => {
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await importSkillFile(formData);
      if (!res.ok) {
        toast.error(res.error.message || "Failed to import skill");
        return;
      }
      const result = res.value;
      toast.success(
        `Skill "${result.displayName || result.name}" imported successfully!`,
      );
      await loadSkills();
      router.push(ROUTES.SETTINGS.SKILLS.path);
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to import skill",
      );
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <PageContainer variant="default">
      <Button
        variant="ghost"
        size="sm"
        asChild
        className="text-muted-foreground hover:text-foreground mb-4 -ml-2 transition-colors"
      >
        <Link href={ROUTES.SETTINGS.SKILLS.path}>
          <ChevronLeft className="mr-1 h-4 w-4" />
          Back to Skills
        </Link>
      </Button>

      <PageHeader
        icon={<BrainCircuit className="text-primary h-8 w-8" />}
        title="New Agent Skill"
        description="Create a skill with metadata and instructions, or upload an existing skill package."
      />

      <SidebarTabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="mt-6 w-full"
      >
        <SidebarTabsList
          items={[
            {
              value: "create",
              label: "Create Skill",
              icon: <Plus className="mr-2 h-4 w-4" />,
            },
            {
              value: "upload",
              label: "Upload Package",
              icon: <Upload className="mr-2 h-4 w-4" />,
            },
          ]}
        />

        <SidebarTabsContent value="create">
          <CreateSkillForm
            defaultProjectId={defaultProjectId}
            defaultAssistantId={defaultAssistantId}
            onSubmit={onSubmitManual}
            onCancel={() => router.push(ROUTES.SETTINGS.SKILLS.path)}
            isSubmitting={isSubmitting}
          />
        </SidebarTabsContent>

        <SidebarTabsContent value="upload">
          <SkillBundleUploader
            onUpload={handleUpload}
            onCancel={() => router.push(ROUTES.SETTINGS.SKILLS.path)}
            isUploading={isUploading}
          />
        </SidebarTabsContent>
      </SidebarTabs>
    </PageContainer>
  );
}
