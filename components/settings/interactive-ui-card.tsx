"use client";

import { Eye, EyeOff } from "lucide-react";
import { useCallback } from "react";
import { toast } from "sonner";
import { DynamicUIBlock } from "@/components/chat/generative-ui/dynamic-ui-block";
import { GenerativeUIProvider } from "@/components/chat/generative-ui/generative-ui-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { InteractiveUiComponentInfo } from "@/config/interactive-ui-catalog-meta";

export interface InteractiveUiCardProps {
  component: InteractiveUiComponentInfo;
  showPreview: boolean;
  onTogglePreview: () => void;
}

/**
 * Displays one supported Interactive UI component with its derived prop schema
 * and a lazy toggle that mounts a live {@link DynamicUIBlock} preview on demand.
 */
export function InteractiveUiCard({
  component,
  showPreview,
  onTogglePreview,
}: InteractiveUiCardProps) {
  const handleDemoAction = useCallback((message: string) => {
    toast.info(`Preview action: ${message}`);
  }, []);

  return (
    <Card className="py-3">
      <CardHeader className="flex flex-col items-start justify-between gap-3 px-4 sm:flex-row">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="font-mono text-sm font-semibold">
              {component.name}
            </CardTitle>
            {component.slots.length > 0 && (
              <Badge variant="secondary" className="font-mono text-[10px]">
                slots: {component.slots.join(", ")}
              </Badge>
            )}
          </div>
          <CardDescription className="text-xs leading-relaxed">
            {component.description}
          </CardDescription>
          {component.props.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
              <span className="text-muted-foreground">Props:</span>
              {component.props.map((prop) => (
                <span
                  key={prop.name}
                  className="bg-muted text-foreground/80 rounded-md px-1.5 py-0.5 font-mono"
                >
                  {prop.name}
                  {prop.required ? "" : "?"}:{" "}
                  <span className="text-muted-foreground">{prop.type}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={showPreview}
          onClick={onTogglePreview}
          className="shrink-0 gap-1.5"
        >
          {showPreview ? (
            <>
              <EyeOff className="size-3.5" />
              <span>Hide preview</span>
            </>
          ) : (
            <>
              <Eye className="size-3.5" />
              <span>Preview</span>
            </>
          )}
        </Button>
      </CardHeader>

      {showPreview && (
        <CardContent className="px-4 pt-0">
          <div className="border-border bg-muted/20 rounded-lg border p-4">
            <GenerativeUIProvider sendMessage={handleDemoAction}>
              <DynamicUIBlock rawSpec={component.sampleSpec} className="my-0" />
            </GenerativeUIProvider>
          </div>
        </CardContent>
      )}
    </Card>
  );
}
