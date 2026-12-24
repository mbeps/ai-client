"use client";

import { Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { exportEntityToJson } from "@/lib/data-transfer/export-entity";
import type { PromptExportTabProps } from "@/types/components/prompt/prompt-export-tab";

/**
 * Prompt export tab allowing users to download a single prompt shortcut
 * as a portable unified v1 JSON file.
 */
export function PromptExportTab({
  promptId,
  promptTitle,
}: PromptExportTabProps) {
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      await exportEntityToJson(
        {
          sections: ["prompts"],
          filters: { promptIds: [promptId] },
        },
        "prompt",
        promptTitle,
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>Export Prompt</CardTitle>
        <CardDescription>
          Download this prompt shortcut as a portable JSON file.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button
          type="button"
          disabled={exporting}
          className="gap-2"
          onClick={() => void handleExport()}
        >
          {exporting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          Download JSON
        </Button>
      </CardContent>
    </Card>
  );
}
