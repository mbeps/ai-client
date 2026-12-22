"use client";

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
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
import type { UiTemplateItem } from "@/types/ui-template/ui-template";
import type {
  RenderUiNodeData,
  RenderUiStateBinding,
} from "@/types/workflows/workflow";

const MAX_STATE_BINDINGS = 50;

/** Props for {@link RenderUiConfig}. */
export interface RenderUiConfigProps {
  data: RenderUiNodeData;
  onChange: (updates: Partial<RenderUiNodeData>) => void;
}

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
  return declaredKeys.slice(0, MAX_STATE_BINDINGS).map((key) => ({
    key,
    valueTemplate: existingByKey.get(key) ?? "",
  }));
}

/**
 * Node inspector configuration section for deterministic `render_ui` nodes.
 */
export function RenderUiConfig({ data, onChange }: RenderUiConfigProps) {
  const [templates, setTemplates] = useState<UiTemplateItem[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);
    void listUiTemplates().then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setTemplates(res.value.filter((tpl) => tpl.enabled));
      } else {
        setLoadError("Failed to load UI templates.");
      }
      setIsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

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
    onChange({
      stateBindings: [...data.stateBindings, { key: "", valueTemplate: "" }],
    });
  };

  const handleRemoveBinding = (index: number) => {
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
          onChange={(e) => onChange({ title: e.target.value })}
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
            {data.stateBindings.map((binding, index) => (
              <div key={index} className="flex items-center gap-1.5">
                <Input
                  aria-label={`State key ${index + 1}`}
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
            ))}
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
