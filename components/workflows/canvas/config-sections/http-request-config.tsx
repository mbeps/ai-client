"use client";

import { Plus, Trash2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ParseCurlRequest } from "@/lib/workflows/parse-curl-request";
import { HttpRequestFieldsSchema } from "@/schemas/workflows/http-request-fields";
import type { HttpRequestConfigProps } from "@/types/components/workflows/canvas/config-sections/http-request-config";
import type { HttpRequestNodeData } from "@/types/workflows/workflow";

/**
 * Node inspector configuration section for outbound HTTP Request nodes.
 */
export function HttpRequestConfig({
  canImportCurl,
  data,
  onChange,
}: HttpRequestConfigProps) {
  const [ImportOpen, SetImportOpen] = useState(false);
  const [Command, SetCommand] = useState("");
  const [ErrorMessage, SetErrorMessage] = useState("");
  const ImportId = useId();
  const ImportTrigger = useRef<HTMLButtonElement>(null);

  const handleCloseImport = () => {
    SetImportOpen(false);
    SetCommand("");
    SetErrorMessage("");
    ImportTrigger.current?.focus();
  };

  const handleApplyImport = () => {
    const Result = ParseCurlRequest(Command);
    if (!Result.ok) {
      SetErrorMessage(Result.error);
      return;
    }
    onChange(Result.value);
    handleCloseImport();
  };

  const handleAddHeader = () => {
    onChange({ headers: [...data.headers, { key: "", value: "" }] });
  };

  const handleUpdateHeader = (
    index: number,
    field: "key" | "value",
    value: string,
  ) => {
    onChange({
      headers: data.headers.map((header, idx) =>
        idx === index ? { ...header, [field]: value } : header,
      ),
    });
  };

  const handleRemoveHeader = (index: number) => {
    onChange({ headers: data.headers.filter((_, idx) => idx !== index) });
  };

  return (
    <div className="space-y-4">
      {canImportCurl && (
        <div className="space-y-2">
          <Button
            ref={ImportTrigger}
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={ImportOpen}
            aria-controls={ImportId}
            onClick={() => {
              if (ImportOpen) handleCloseImport();
              else SetImportOpen(true);
            }}
          >
            Import cURL
          </Button>
          <div id={ImportId} hidden={!ImportOpen} className="space-y-2">
            {ImportOpen && (
              <>
                <Label htmlFor={`${ImportId}-command`}>cURL command</Label>
                <Textarea
                  id={`${ImportId}-command`}
                  rows={4}
                  className="font-mono text-xs"
                  value={Command}
                  aria-invalid={Boolean(ErrorMessage)}
                  aria-describedby={`${ImportId}-help ${ImportId}-error`}
                  onChange={(Event) => {
                    SetCommand(Event.target.value);
                    SetErrorMessage("");
                  }}
                />
                <p
                  id={`${ImportId}-help`}
                  className="text-muted-foreground text-xs"
                >
                  Applying replaces the method, URL, headers, and body. Save the
                  workflow to keep the changes.
                </p>
                <div
                  id={`${ImportId}-error`}
                  role="alert"
                  className="text-destructive text-xs"
                >
                  {ErrorMessage}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={handleApplyImport}>
                    Apply import
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleCloseImport}
                  >
                    Cancel
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <Label>Method</Label>
          <Select
            value={data.method}
            onValueChange={(value) =>
              onChange({ method: value as HttpRequestNodeData["method"] })
            }
          >
            <SelectTrigger aria-label="Method">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {HttpRequestFieldsSchema.shape.method.options.map((method) => (
                <SelectItem key={method} value={method}>
                  {method}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="col-span-2 space-y-1.5">
          <Label htmlFor="http-request-url">Request URL</Label>
          <Input
            id="http-request-url"
            value={data.url}
            onChange={(e) => onChange({ url: e.target.value })}
            placeholder="https://api.example.com/v1/items"
          />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>Headers</Label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleAddHeader}
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Add Header
          </Button>
        </div>
        {data.headers.map((header, index) => (
          <div key={`${index}`} className="flex items-center gap-2">
            <Input
              value={header.key}
              onChange={(e) => handleUpdateHeader(index, "key", e.target.value)}
              placeholder="Header-Name"
              className="text-xs"
            />
            <Input
              value={header.value}
              onChange={(e) =>
                handleUpdateHeader(index, "value", e.target.value)
              }
              placeholder="Value or {{var}}"
              className="text-xs"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Remove header"
              onClick={() => handleRemoveHeader(index)}
            >
              <Trash2 className="text-destructive h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
      </div>

      {data.method !== "GET" && (
        <div className="space-y-1.5">
          <Label htmlFor="http-request-body">JSON / Request Body</Label>
          <Textarea
            id="http-request-body"
            rows={4}
            value={data.body ?? ""}
            onChange={(e) => onChange({ body: e.target.value })}
            placeholder='{"summary": {{json step1.summary}}}'
            className="font-mono text-xs"
          />
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="http-timeout-ms">Timeout (ms)</Label>
        <Input
          id="http-timeout-ms"
          type="number"
          min={500}
          max={60000}
          value={data.timeoutMs ?? 15000}
          onChange={(e) =>
            onChange({ timeoutMs: Number(e.target.value) || 15000 })
          }
        />
      </div>

      <div className="flex items-center justify-between rounded-lg border p-3">
        <div className="space-y-0.5">
          <Label htmlFor="http-review-switch">Require Review Gate</Label>
          <p className="text-muted-foreground text-xs">
            Pause before executing or continuing past this HTTP request.
          </p>
        </div>
        <Switch
          id="http-review-switch"
          checked={Boolean(data.requiresReview)}
          onCheckedChange={(checked) => onChange({ requiresReview: checked })}
        />
      </div>
    </div>
  );
}
