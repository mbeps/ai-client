"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { cleanupUnclaimedWorkflowInputs } from "@/actions/workflow-runs/cleanup-unclaimed-workflow-inputs";
import { createWorkflowRun } from "@/actions/workflow-runs/create-workflow-run";
import { uploadWorkflowRunFiles } from "@/components/workflows/editor/workflow-editor-helpers";
import { ROUTES } from "@/config/routes";
import { getLogger } from "@/lib/logger";
import type { UseWorkflowRunDialogParams } from "@/types/components/workflows/editor/use-workflow-run-dialog";

const log = getLogger(["app", "workflows", "run-dialog"]);

async function cleanupUploads(ids: string[]) {
  if (ids.length === 0) return;
  try {
    const result = await cleanupUnclaimedWorkflowInputs(ids);
    if (!result.ok) {
      log.warn("Workflow input cleanup failed ({code})", {
        code: result.error.code,
      });
    }
  } catch {
    log.warn("Workflow input cleanup request failed");
  }
}

/**
 * Manages the manual workflow run dialog, file uploads, and run creation action.
 */
export function useWorkflowRunDialog({
  workflowId,
  requiresFileUpload,
  handleApiError,
}: UseWorkflowRunDialogParams) {
  const router = useRouter();
  const [runDialogOpen, setRunDialogOpen] = useState(false);
  const [runFiles, setRunFiles] = useState<File[]>([]);
  const [initialInputJson, setInitialInputJson] = useState("");
  const [dryRun, setDryRun] = useState(false);
  const [isStartingRun, setIsStartingRun] = useState(false);

  const handleStartRun = async () => {
    if (requiresFileUpload && runFiles.length === 0) {
      toast.error("Please select at least one input file");
      return;
    }

    let initialData: Record<string, unknown> = {};
    if (initialInputJson.trim()) {
      try {
        const parsed: unknown = JSON.parse(initialInputJson);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          toast.error("Trigger payload must be a JSON object");
          return;
        }
        initialData = parsed as Record<string, unknown>;
      } catch {
        toast.error("Invalid JSON trigger payload");
        return;
      }
    }

    setIsStartingRun(true);
    let uploadedIds: string[] = [];
    try {
      const uploadRes = await uploadWorkflowRunFiles(runFiles);
      if (!uploadRes.ok) {
        handleApiError(uploadRes.error, "Failed to upload files");
        return;
      }
      uploadedIds = uploadRes.value;

      const res = await createWorkflowRun({
        workflowId,
        dryRun,
        initialData,
        inputAttachmentIds: uploadedIds,
      });
      if (!res.ok) {
        void cleanupUploads(uploadedIds);
        handleApiError(res.error, "Failed to start workflow run");
        return;
      }

      toast.success("Workflow run started");
      setRunDialogOpen(false);
      setRunFiles([]);
      setInitialInputJson("");
      router.push(ROUTES.WORKFLOWS.AUTOMATIONS.runs(workflowId, res.value.id));
    } catch (err) {
      void cleanupUploads(uploadedIds);
      handleApiError(err, "Failed to start workflow run");
    } finally {
      setIsStartingRun(false);
    }
  };

  return {
    runDialogOpen,
    setRunDialogOpen,
    runFiles,
    setRunFiles,
    initialInputJson,
    setInitialInputJson,
    dryRun,
    setDryRun,
    isStartingRun,
    handleStartRun,
  };
}
