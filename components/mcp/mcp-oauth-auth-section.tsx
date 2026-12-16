"use client";

import { ExternalLink, Loader2, X } from "lucide-react";
import type { Control, FieldValues, Path } from "react-hook-form";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";

/**
 * Props for McpOAuthAuthSection component.
 *
 * @template T - React Hook Form field values type
 * @author Maruf Bepary
 */
export interface McpOAuthAuthSectionProps<T extends FieldValues> {
  control: Control<FieldValues>;
  inputClass?: string;
  isInstalled?: boolean;
  serverId?: string;
  oauthConnected?: boolean;
  onOAuthConnect?: () => Promise<void> | void;
  onOAuthDisconnect?: () => Promise<void> | void;
  isOAuthConnecting?: boolean;
  isOAuthDisconnecting?: boolean;
  _fieldTypeWitness?: Path<T>;
}

/**
 * Renders OAuth 2.1 connection status banner and optional pre-registered OAuth client settings.
 *
 * @template T - React Hook Form field values type
 * @author Maruf Bepary
 */
export function McpOAuthAuthSection<T extends FieldValues>({
  control,
  inputClass,
  isInstalled = false,
  serverId,
  oauthConnected = false,
  onOAuthConnect,
  onOAuthDisconnect,
  isOAuthConnecting = false,
  isOAuthDisconnecting = false,
}: McpOAuthAuthSectionProps<T>) {
  return (
    <>
      <div className="bg-muted/50 flex flex-col justify-between gap-3 rounded-lg border p-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">OAuth Status</span>
            {oauthConnected ? (
              <Badge
                variant="default"
                className="bg-emerald-600 text-white hover:bg-emerald-700"
              >
                Connected
              </Badge>
            ) : (
              <Badge variant="outline">Not Connected</Badge>
            )}
          </div>
          <p className="text-muted-foreground text-xs">
            {serverId
              ? oauthConnected
                ? "OAuth tokens are active and automatically refreshed."
                : "Authorize your account with the remote MCP server to use tools."
              : "Save server configuration first to initiate OAuth authorization."}
          </p>
        </div>

        {serverId && (
          <div className="flex shrink-0 items-center gap-2">
            {oauthConnected ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isOAuthDisconnecting}
                onClick={onOAuthDisconnect}
                className="text-xs"
              >
                {isOAuthDisconnecting ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <X className="mr-1.5 size-3.5" />
                )}
                Disconnect
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={isOAuthConnecting}
                onClick={onOAuthConnect}
                className="text-xs"
              >
                {isOAuthConnecting ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <ExternalLink className="mr-1.5 size-3.5" />
                )}
                Connect Account
              </Button>
            )}
          </div>
        )}
      </div>

      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="advanced-settings" className="border-none">
          <AccordionTrigger className="hover:text-foreground text-muted-foreground py-2 text-sm font-medium">
            Advanced Settings
          </AccordionTrigger>
          <AccordionContent className="space-y-4 pt-2">
            <FormField
              control={control}
              name={"oauthClientId" as Path<T>}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Client ID (Optional)</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Leave empty for dynamic client registration"
                      {...field}
                      value={field.value ?? ""}
                      className={inputClass}
                    />
                  </FormControl>
                  <FormDescription className="text-xs">
                    Pre-registered OAuth client ID. Leave blank if the server
                    supports Dynamic Client Registration (RFC 7591) or Client ID
                    Metadata Documents.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={control}
              name={"oauthClientSecret" as Path<T>}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Client Secret (Optional)</FormLabel>
                  <FormControl>
                    <Input
                      type="password"
                      placeholder={
                        isInstalled
                          ? "Installed server client secret"
                          : "Leave empty to keep existing or if not required"
                      }
                      {...field}
                      value={field.value ?? ""}
                      className={inputClass}
                    />
                  </FormControl>
                  <FormDescription className="text-xs">
                    Pre-registered client secret. Encrypted at rest using
                    AES-256-GCM.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={control}
              name={"oauthScope" as Path<T>}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Custom Scope (Optional)</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="e.g. read write"
                      {...field}
                      value={field.value ?? ""}
                      disabled={isInstalled}
                      className={inputClass}
                    />
                  </FormControl>
                  <FormDescription className="text-xs">
                    OAuth 2.0 authorization scope string.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </>
  );
}
