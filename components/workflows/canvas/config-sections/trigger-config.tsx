"use client";

import { Check, Copy, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ScheduleTriggerConfig } from "@/components/workflows/canvas/config-sections/schedule-trigger-config";
import { ROUTES } from "@/config/routes";
import type { TriggerConfigProps } from "@/types/components/workflows/canvas/config-sections/trigger-config";

/**
 * Node inspector configuration section for Manual Trigger and Webhook Trigger nodes.
 */
export function TriggerConfig({
  workflowId,
  webhookSecret,
  requiresFileUpload,
  onRequiresFileUploadChange,
  data,
  onChange,
  onRegenerateWebhookSecret,
}: TriggerConfigProps) {
  const [copied, setCopied] = useState(false);
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endpointCopyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        clearTimeout(copyTimeoutRef.current);
      }
      if (endpointCopyTimeoutRef.current) {
        clearTimeout(endpointCopyTimeoutRef.current);
      }
    };
  }, []);

  if (data.kind === "manual_trigger") {
    return (
      <div className="flex items-center justify-between rounded-lg border p-3">
        <div className="space-y-0.5">
          <Label htmlFor="manual-trigger-file-upload">
            Require File Upload on Run
          </Label>
          <p className="text-muted-foreground text-xs">
            Prompt user for input files before executing manually.
          </p>
        </div>
        <Switch
          id="manual-trigger-file-upload"
          checked={Boolean(requiresFileUpload)}
          onCheckedChange={(checked) => onRequiresFileUploadChange?.(checked)}
        />
      </div>
    );
  }

  if (data.kind === "schedule_trigger") {
    return <ScheduleTriggerConfig data={data} onChange={onChange} />;
  }

  const endpointPath = ROUTES.API.WEBHOOKS.workflow(workflowId || "new");

  const copyWithFeedback = async (
    text: string,
    setFlag: (value: boolean) => void,
    timeoutRef: React.RefObject<ReturnType<typeof setTimeout> | null>,
    errorMessage: string,
  ) => {
    try {
      await navigator.clipboard?.writeText(text);
      setFlag(true);
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
      timeoutRef.current = setTimeout(() => {
        setFlag(false);
        timeoutRef.current = null;
      }, 1500);
    } catch {
      toast.error(errorMessage);
    }
  };

  const handleCopyEndpoint = () =>
    copyWithFeedback(
      endpointPath,
      setCopiedEndpoint,
      endpointCopyTimeoutRef,
      "Failed to copy webhook endpoint",
    );

  const handleCopySecret = () => {
    if (!webhookSecret) return;
    return copyWithFeedback(
      webhookSecret,
      setCopied,
      copyTimeoutRef,
      "Failed to copy webhook secret",
    );
  };

  const handleRegenerate = async () => {
    if (!onRegenerateWebhookSecret) return;
    setIsRegenerating(true);
    try {
      await onRegenerateWebhookSecret();
    } finally {
      setIsRegenerating(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label>Webhook Endpoint</Label>
        <div className="flex items-center gap-2">
          <div className="bg-muted/50 min-w-0 flex-1 rounded-md border px-3 py-2 font-mono text-xs break-all">
            POST {endpointPath}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Copy webhook endpoint"
            onClick={handleCopyEndpoint}
          >
            {copiedEndpoint ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </Button>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="webhook-secret-header">Secret Header Name</Label>
        <Input
          id="webhook-secret-header"
          value={data.secretHeaderName ?? "x-webhook-secret"}
          onChange={(e) => onChange({ secretHeaderName: e.target.value })}
          placeholder="x-webhook-secret"
        />
      </div>

      <div className="space-y-1.5">
        <Label>Signing Secret</Label>
        <div className="flex items-center gap-2">
          <Input
            readOnly
            value={webhookSecret ?? "Saved after first workflow save"}
            className="font-mono text-xs"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!webhookSecret}
            onClick={handleCopySecret}
          >
            {copied ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </Button>
          {onRegenerateWebhookSecret && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRegenerating}
              onClick={handleRegenerate}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              Regenerate Secret
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="webhook-sample-payload">Sample JSON Payload</Label>
        <Textarea
          id="webhook-sample-payload"
          rows={4}
          value={data.samplePayload ?? ""}
          onChange={(e) => onChange({ samplePayload: e.target.value })}
          placeholder='{"event": "invoice.created"}'
          className="font-mono text-xs"
        />
      </div>
    </div>
  );
}
