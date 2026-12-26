"use client";

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { listUiTemplates } from "@/actions/ui-templates/ui-template-actions";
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
import { FORBIDDEN_UI_STATE_KEYS } from "@/config/ui-templates";
import type { RenderUiConfigProps } from "@/types/components/workflows/canvas/config-sections/render-ui-config";
import type { UiTemplateItem } from "@/types/ui-template/ui-template";
import type { RenderUiStateBinding } from "@/types/workflows/workflow";

const MAX_STATE_BINDINGS = 50;

/**
 * Generates initial data-binding entries matching the variable placeholders referenced in a UI template.
 */
function buildBindingsForTemplate(
  template: UiTemplateItem,
  existing: RenderUiStateBinding[],
): RenderUiStateBinding[] {
  const existingByKey = new Map(
    existing.map((b) => [b.key.trim(), b.valueTemplate]),
  );
  const declaredKeys = Object.keys(template.defaultState).filter(
    (key) => !FORBIDDEN_UI_STATE_KEYS.has(key),
  );
  if (declaredKeys.length === 0) {
    return existing;
  }
  const declaredSet = new Set(declaredKeys);
  const merged: RenderUiStateBinding[] = declaredKeys.map((key) => ({
    key,
    valueTemplate: existingByKey.get(key) ?? "",
  }));
  for (const binding of existing) {
    const trimmedKey = binding.key.trim();
    if (
      trimmedKey &&
      !declaredSet.has(trimmedKey) &&
      !FORBIDDEN_UI_STATE_KEYS.has(trimmedKey)
    ) {
      merged.push(binding);
    }
  }
  return merged.slice(0, MAX_STATE_BINDINGS);
}

/**
 * Validates a UI binding key for emptiness, format, and uniqueness across sibling bindings.
 */
function getBindingKeyError(
  key: string,
  counts: Map<string, number>,
): string | null {
  const trimmed = key.trim();
  if (!trimmed) return "Key cannot be empty.";
  if (FORBIDDEN_UI_STATE_KEYS.has(trimmed)) {
    return `Key "${trimmed}" is forbidden.`;
  }
  if (counts.get(trimmed)! > 1) {
    return `Duplicate key "${trimmed}".`;
  }
  return null;
}

/**
 * Node inspector configuration section for deterministic `render_ui` nodes.
 */
export function RenderUiConfig({ data, onChange }: RenderUiConfigProps) {
  const [templates, setTemplates] = useState<UiTemplateItem[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const nextRowIdRef = useRef(0);
  const rowIdsRef = useRef<string[]>([]);

  while (rowIdsRef.current.length < data.stateBindings.length) {
    rowIdsRef.current.push(`binding-${nextRowIdRef.current++}`);
  }
  if (rowIdsRef.current.length > data.stateBindings.length) {
    rowIdsRef.current = rowIdsRef.current.slice(0, data.stateBindings.length);
  }

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);
    void listUiTemplates()
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setTemplates(res.value.filter((tpl) => tpl.enabled));
        } else {
          setLoadError("Failed to load UI templates.");
        }
        setIsLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadError("Failed to load UI templates.");
        setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const bindingKeyCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const binding of data.stateBindings) {
      const trimmed = binding.key.trim();
      if (trimmed) {
        counts.set(trimmed, (counts.get(trimmed) ?? 0) + 1);
      }
    }
    return counts;
  }, [data.stateBindings]);

  const currentTemplateName = data.templateName.trim();
  const isTemplateMissing = useMemo(
    () =>
      !isLoading &&
      !loadError &&
      Boolean(currentTemplateName) &&
      !templates.some((tpl) => tpl.name === currentTemplateName),
    [currentTemplateName, isLoading, loadError, templates],
  );

  const handleSelectTemplate = (slug: string) => {
    const selected = templates.find((tpl) => tpl.name === slug);
    if (!selected) return;
    onChange({
      templateName: slug,
      stateBindings: buildBindingsForTemplate(selected, data.stateBindings),
    });
  };

  const handleUpdateBinding = (
    index: number,
    updates: Partial<RenderUiStateBinding>,
  ) => {
    const next = data.stateBindings.map((binding, idx) =>
      idx === index ? { ...binding, ...updates } : binding,
    );
    onChange({ stateBindings: next });
  };

  const handleAddBinding = () => {
    rowIdsRef.current = [
      ...rowIdsRef.current,
      `binding-${nextRowIdRef.current++}`,
    ];
    onChange({
      stateBindings: [...data.stateBindings, { key: "", valueTemplate: "" }],
    });
  };

  const handleRemoveBinding = (index: number) => {
    rowIdsRef.current = rowIdsRef.current.filter((_, idx) => idx !== index);
    onChange({
      stateBindings: data.stateBindings.filter((_, idx) => idx !== index),
    });
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="render-ui-template">UI Template</Label>
        <Select
          value={currentTemplateName || undefined}
          onValueChange={handleSelectTemplate}
        >
          <SelectTrigger id="render-ui-template" aria-label="UI Template">
            <SelectValue
              placeholder={
                isLoading ? "Loading templates..." : "Select a template"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {isTemplateMissing && (
              <SelectItem value={currentTemplateName} disabled>
                {currentTemplateName} (unavailable)
              </SelectItem>
            )}
            {templates.map((tpl) => (
              <SelectItem key={tpl.id} value={tpl.name}>
                {tpl.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {loadError && <p className="text-destructive text-xs">{loadError}</p>}
        {isTemplateMissing && (
          <p className="text-destructive text-xs">
            Template &quot;{currentTemplateName}&quot; is missing or disabled.
          </p>
        )}
        {!isLoading && !loadError && templates.length === 0 && (
          <p className="text-muted-foreground text-xs">
            No enabled UI templates yet. Save one from Chat or Settings.
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="render-ui-title">Title Override</Label>
        <Input
          id="render-ui-title"
          placeholder="Optional artifact title"
          value={data.title ?? ""}
          onChange={(e) => onChange({ title: e.target.value || undefined })}
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-medium">State Bindings</Label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={data.stateBindings.length >= MAX_STATE_BINDINGS}
            onClick={handleAddBinding}
          >
            <Plus className="mr-1 h-3 w-3" />
            Add Binding
          </Button>
        </div>

        {data.stateBindings.length === 0 ? (
          <p className="text-muted-foreground rounded-md border border-dashed p-3 text-center text-xs">
            No state bindings configured. Select a template or add bindings to
            inject typed workflow values.
          </p>
        ) : (
          <div className="space-y-2">
            {data.stateBindings.map((binding, index) => {
              const rowKey = rowIdsRef.current[index]!;
              const keyError = getBindingKeyError(
                binding.key,
                bindingKeyCounts,
              );
              return (
                <div key={rowKey} className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <Input
                      aria-label={`State key ${index + 1}`}
                      aria-invalid={Boolean(keyError)}
                      placeholder="key"
                      value={binding.key}
                      onChange={(e) =>
                        handleUpdateBinding(index, { key: e.target.value })
                      }
                      className="h-8 w-1/3 font-mono text-xs"
                    />
                    <Input
                      aria-label={`Value template ${index + 1}`}
                      placeholder="{{step1.field}}"
                      value={binding.valueTemplate}
                      onChange={(e) =>
                        handleUpdateBinding(index, {
                          valueTemplate: e.target.value,
                        })
                      }
                      className="h-8 flex-1 font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-destructive h-8 w-8 shrink-0"
                      aria-label={`Remove binding ${index + 1}`}
                      onClick={() => handleRemoveBinding(index)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  {keyError && (
                    <p className="text-destructive text-[11px]">{keyError}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between rounded-lg border p-3">
        <div className="space-y-0.5 pr-3">
          <Label htmlFor="render-ui-wait-for-input" className="text-xs">
            Wait for User Input
          </Label>
          <p className="text-muted-foreground text-[11px]">
            Pause after rendering so the user can review or submit form values.
          </p>
        </div>
        <Switch
          id="render-ui-wait-for-input"
          checked={Boolean(data.waitForInput)}
          onCheckedChange={(checked) => onChange({ waitForInput: checked })}
        />
      </div>
    </div>
  );
}
