"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

/**
 * Represents header row.
 *
 * @author Maruf Bepary
 */
type HeaderRow = { key: string; value: string };

/**
 * Represents provider form fields props.
 *
 * @author Maruf Bepary
 */
type ProviderFormFieldsProps = {
  name: string;
  baseUrl: string;
  apiKey: string;
  requiresKey: boolean;
  isEnabled: boolean;
  headerRows: HeaderRow[];
  /** True when editing an existing provider; affects API key placeholder text. */
  isEdit: boolean;
  /** True when editing an existing provider that has custom headers saved. */
  hasSavedHeaders?: boolean;
  /** True when the user chose to clear saved custom headers on update. */
  clearHeaders?: boolean;
  onNameChange: (value: string) => void;
  onBaseUrlChange: (value: string) => void;
  onApiKeyChange: (value: string) => void;
  onRequiresKeyChange: (value: boolean) => void;
  onIsEnabledChange: (value: boolean) => void;
  onHeaderRowsChange: (rows: HeaderRow[]) => void;
  onClearHeadersChange?: (clear: boolean) => void;
};

/**
 * Shared form field set for provider create and edit pages.
 * Renders name, base URL, API key, requires-key toggle, enabled toggle,
 * and custom HTTP headers with add/remove support.
 *
 * @author Maruf Bepary
 */
export function ProviderFormFields({
  name,
  baseUrl,
  apiKey,
  requiresKey,
  isEnabled,
  headerRows,
  isEdit,
  hasSavedHeaders = false,
  clearHeaders = false,
  onNameChange,
  onBaseUrlChange,
  onApiKeyChange,
  onRequiresKeyChange,
  onIsEnabledChange,
  onHeaderRowsChange,
  onClearHeadersChange,
}: ProviderFormFieldsProps) {
  const updateRow = (index: number, patch: Partial<HeaderRow>): void => {
    const next = [...headerRows];
    next[index] = { ...next[index], ...patch };
    onHeaderRowsChange(next);
  };

  const addRow = (): void => {
    onHeaderRowsChange([...headerRows, { key: "", value: "" }]);
  };

  const removeRow = (index: number): void => {
    const next = headerRows.filter((_, i) => i !== index);
    onHeaderRowsChange(next.length > 0 ? next : [{ key: "", value: "" }]);
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="provider-name">Name</Label>
        <Input
          id="provider-name"
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder="e.g. OpenRouter, Ollama, Groq"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="provider-url">Base URL</Label>
        <Input
          id="provider-url"
          value={baseUrl}
          onChange={(e) => onBaseUrlChange(e.target.value)}
          placeholder="https://openrouter.ai/api/v1"
        />
      </div>

      <div className="flex items-center justify-between rounded-md border p-3">
        <div>
          <p className="text-sm font-medium">Requires API key</p>
          <p className="text-muted-foreground text-xs">
            Disable for keyless providers such as local Ollama instances.
          </p>
        </div>
        <Switch
          checked={requiresKey}
          onCheckedChange={onRequiresKeyChange}
          aria-label="Requires API key"
        />
      </div>

      {requiresKey && (
        <div className="space-y-2">
          <Label htmlFor="provider-api-key">API Key</Label>
          <Input
            id="provider-api-key"
            value={apiKey}
            onChange={(e) => onApiKeyChange(e.target.value)}
            type="password"
            placeholder={isEdit ? "Leave empty to keep current key" : "sk-..."}
          />
          <p className="text-muted-foreground text-xs">
            The key is encrypted before storage and can never be read back.
            Replace it to change it.
          </p>
        </div>
      )}

      <div className="flex items-center justify-between rounded-md border p-3">
        <div>
          <p className="text-sm font-medium">Enabled</p>
          <p className="text-muted-foreground text-xs">
            Disabled providers stay configured but hidden from runtime routing.
          </p>
        </div>
        <Switch
          checked={isEnabled}
          onCheckedChange={onIsEnabledChange}
          aria-label="Provider enabled"
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>Custom Headers</Label>
          <Button type="button" variant="outline" size="sm" onClick={addRow}>
            <Plus className="mr-2 h-4 w-4" />
            Add Header
          </Button>
        </div>
        {isEdit && hasSavedHeaders && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground text-xs">
              {clearHeaders
                ? "Saved headers will be cleared on save."
                : "Custom headers are encrypted and cannot be read back. Leave empty to keep current headers, or enter new key-value pairs to replace them."}
            </p>
            {onClearHeadersChange && (
              <Button
                type="button"
                variant={clearHeaders ? "secondary" : "ghost"}
                size="sm"
                onClick={() => onClearHeadersChange(!clearHeaders)}
              >
                {clearHeaders ? "Keep saved headers" : "Clear saved headers"}
              </Button>
            )}
          </div>
        )}
        <div className="space-y-2">
          {headerRows.map((row, index) => (
            <div key={index} className="flex items-center gap-2">
              <Input
                value={row.key}
                onChange={(e) => updateRow(index, { key: e.target.value })}
                placeholder="Header name"
                aria-label={`Header name ${index + 1}`}
              />
              <Input
                value={row.value}
                onChange={(e) => updateRow(index, { value: e.target.value })}
                aria-label={`Header value ${index + 1}`}
                placeholder={
                  isEdit && hasSavedHeaders
                    ? "Saved — enter new value to replace"
                    : "Header value"
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive h-9 w-9"
                onClick={() => removeRow(index)}
                aria-label={`Remove header ${index + 1}`}
              >
                <Trash2 className="h-4 w-4" />
                <span className="sr-only">Remove</span>
              </Button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
