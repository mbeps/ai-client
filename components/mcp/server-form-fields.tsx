"use client";

import { Key, ShieldCheck, ShieldOff } from "lucide-react";
import type {
  Control,
  FieldValues,
  Path,
  PathValue,
  UseFormReturn,
} from "react-hook-form";
import { McpHeadersAuthSection } from "@/components/mcp/mcp-headers-auth-section";
import { McpOAuthAuthSection } from "@/components/mcp/mcp-oauth-auth-section";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * Props for ServerFormFields component.
 *
 * @interface ServerFormFieldsProps
 * @template T - React Hook Form field values type
 */
export interface ServerFormFieldsProps<T extends FieldValues> {
  /** React Hook Form instance managing form state. */
  form: UseFormReturn<T>;
  /** Apply bg-background and font-mono to inputs (edit form style). Default false. */
  styled?: boolean;
  /** Custom placeholder for the headers textarea. */
  headerPlaceholder?: string;
  /** Whether the server is an installed community tool (read-only name/url/isPublic). */
  isInstalled?: boolean;
  /** Whether to show the public server sharing toggle. Default true. */
  showPublicToggle?: boolean;
  /** ID of the server being edited, if already saved. */
  serverId?: string;
  /** Whether OAuth 2.1 is currently connected for the authenticated user. */
  oauthConnected?: boolean;
  /** Callback to initiate OAuth authorization flow. */
  onOAuthConnect?: () => Promise<void> | void;
  /** Callback to disconnect OAuth credentials. */
  onOAuthDisconnect?: () => Promise<void> | void;
  /** Whether OAuth connect action is pending. */
  isOAuthConnecting?: boolean;
  /** Whether OAuth disconnect action is pending. */
  isOAuthDisconnecting?: boolean;
  /** Whether to clear saved custom headers on installed servers. */
  clearHeaders?: boolean;
  /** Callback when clearHeaders toggle changes. */
  onClearHeadersChange?: (clear: boolean) => void;
}

/**
 * Renders shared form fields for MCP server configuration.
 * Includes connection fields (name, url), horizontal segmented auth tabs (No Auth, API Key, OAuth 2.1),
 * co-located auth configuration sections, and public sharing toggle.
 *
 * @template T - React Hook Form field values type
 * @param props - Component props
 * @author Maruf Bepary
 */
export function ServerFormFields<T extends FieldValues>({
  form,
  styled = false,
  headerPlaceholder,
  isInstalled = false,
  showPublicToggle = true,
  serverId,
  oauthConnected = false,
  onOAuthConnect,
  onOAuthDisconnect,
  isOAuthConnecting = false,
  isOAuthDisconnecting = false,
  clearHeaders = false,
  onClearHeadersChange,
}: ServerFormFieldsProps<T>) {
  const inputClass = styled ? "bg-background font-mono" : undefined;

  const control = form.control as unknown as Control<FieldValues>;
  const authTypeValue =
    (form.watch("authType" as Path<T>) as string | undefined) ?? "none";

  return (
    <>
      <FormField
        control={control}
        name={"name" as Path<T>}
        render={({ field }) => (
          <FormItem>
            <FormLabel>Name</FormLabel>
            <FormControl>
              <Input
                placeholder="My MCP Server"
                {...field}
                disabled={isInstalled}
                className={inputClass}
              />
            </FormControl>
            {isInstalled && (
              <FormDescription className="text-xs">
                Managed by the upstream community server.
              </FormDescription>
            )}
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name={"url" as Path<T>}
        render={({ field }) => (
          <FormItem>
            <FormLabel>Endpoint URL</FormLabel>
            <FormControl>
              <Input
                placeholder="https://mcp.example.com/sse"
                {...field}
                disabled={isInstalled}
                className={inputClass}
              />
            </FormControl>
            {isInstalled && (
              <FormDescription className="text-xs">
                Managed by the upstream community server.
              </FormDescription>
            )}
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name={"authType" as Path<T>}
        render={({ field }) => (
          <FormItem className="space-y-2">
            <FormLabel>Authentication Method</FormLabel>
            <FormControl>
              <Tabs
                value={field.value ?? "none"}
                onValueChange={(val) => {
                  field.onChange(val);
                  if (val === "none") {
                    form.setValue(
                      "headers" as Path<T>,
                      "" as PathValue<T, Path<T>>,
                      {
                        shouldDirty: true,
                      },
                    );
                  }
                }}
                className="w-full"
              >
                <TabsList className="bg-muted grid h-auto w-full grid-cols-3 p-1">
                  <TabsTrigger
                    value="none"
                    disabled={isInstalled}
                    className="data-[state=active]:bg-background flex flex-col items-center gap-1 py-2 text-xs sm:flex-row sm:gap-2 sm:py-1.5 sm:text-sm"
                  >
                    <ShieldOff className="size-4 shrink-0" />
                    <span>No Auth</span>
                  </TabsTrigger>
                  <TabsTrigger
                    value="headers"
                    disabled={isInstalled}
                    className="data-[state=active]:bg-background flex flex-col items-center gap-1 py-2 text-xs sm:flex-row sm:gap-2 sm:py-1.5 sm:text-sm"
                  >
                    <Key className="size-4 shrink-0" />
                    <span>API Key</span>
                  </TabsTrigger>
                  <TabsTrigger
                    value="oauth"
                    disabled={isInstalled}
                    className="data-[state=active]:bg-background flex flex-col items-center gap-1 py-2 text-xs sm:flex-row sm:gap-2 sm:py-1.5 sm:text-sm"
                  >
                    <ShieldCheck className="size-4 shrink-0" />
                    <span>OAuth 2.1</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </FormControl>
            <FormDescription className="text-xs">
              Select how authentication credentials should be provided to this
              server.
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      {authTypeValue === "oauth" && (
        <McpOAuthAuthSection<T>
          control={control}
          inputClass={inputClass}
          isInstalled={isInstalled}
          serverId={serverId}
          oauthConnected={oauthConnected}
          onOAuthConnect={onOAuthConnect}
          onOAuthDisconnect={onOAuthDisconnect}
          isOAuthConnecting={isOAuthConnecting}
          isOAuthDisconnecting={isOAuthDisconnecting}
        />
      )}

      {authTypeValue === "headers" && (
        <McpHeadersAuthSection<T>
          form={form}
          inputClass={inputClass}
          headerPlaceholder={headerPlaceholder}
          styled={styled}
          isInstalled={isInstalled}
          clearHeaders={clearHeaders}
          onClearHeadersChange={onClearHeadersChange}
        />
      )}

      {!isInstalled && showPublicToggle && (
        <div className="mt-4 border-t pt-4">
          <FormField
            control={control}
            name={"isPublic" as Path<T>}
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4 shadow-sm">
                <div className="space-y-0.5">
                  <FormLabel>Public Server</FormLabel>
                  <FormDescription>
                    Share this server configuration with the community.
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
              </FormItem>
            )}
          />
        </div>
      )}
    </>
  );
}
