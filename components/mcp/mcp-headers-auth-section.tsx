"use client";

import { useMemo, useState } from "react";
import type { FieldValues, Path, PathValue } from "react-hook-form";
import { HeaderPairsEditor } from "@/components/mcp/header-pairs-editor";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  FormControl,
  FormDescription,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { HeaderPair } from "@/types/components/mcp/header-pairs-editor";
import type { McpHeadersAuthSectionProps } from "@/types/components/mcp/mcp-headers-auth-section";

const AUTH_HEADER_KEYS = new Set(["authorization", "x-api-key", "api-key"]);

/**
 * Extracts the authentication header entry from a list of header entries, stripping any Bearer prefix.
 */
function extractAuthHeaderEntry(entries: [string, unknown][]): {
  apiKey: string;
  keyHeaderName: string;
  authKey?: string;
} {
  const authEntry = entries.find(
    ([k, v]) => AUTH_HEADER_KEYS.has(k.toLowerCase()) && typeof v === "string",
  );
  if (!authEntry) {
    return { apiKey: "", keyHeaderName: "Authorization" };
  }

  const keyHeaderName = authEntry[0];
  const rawVal = authEntry[1] as string;
  const apiKey =
    keyHeaderName.toLowerCase() === "authorization"
      ? rawVal.replace(/^bearer\s+/i, "")
      : rawVal;

  return { apiKey, keyHeaderName, authKey: keyHeaderName };
}

/**
 * Safely parses raw JSON headers string into structured API key and custom header pairs.
 *
 * @param rawHeaders - Raw JSON string or null/undefined
 * @returns Structured header data
 */
function parseInitialHeaders(rawHeaders?: string | null): {
  apiKey: string;
  keyHeaderName: string;
  pairs: HeaderPair[];
} {
  if (!rawHeaders || typeof rawHeaders !== "string" || !rawHeaders.trim()) {
    return { apiKey: "", keyHeaderName: "Authorization", pairs: [] };
  }

  try {
    const parsed = JSON.parse(rawHeaders);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return { apiKey: "", keyHeaderName: "Authorization", pairs: [] };
    }

    const entries = Object.entries(parsed) as [string, unknown][];
    const { apiKey, keyHeaderName, authKey } = extractAuthHeaderEntry(entries);
    const pairs: HeaderPair[] = [];

    for (const [k, v] of entries) {
      if (k !== authKey && typeof v === "string") {
        pairs.push({ id: crypto.randomUUID(), key: k, value: v });
      }
    }

    return { apiKey, keyHeaderName, pairs };
  } catch {
    return { apiKey: "", keyHeaderName: "Authorization", pairs: [] };
  }
}

/**
 * Serializes API key, header name, and custom header pairs into a JSON headers string.
 *
 * @param key - The secret API key / token
 * @param headerName - The HTTP header name (defaults to Authorization)
 * @param pairs - Additional custom header pairs
 * @returns Serialized JSON string or empty string
 */
function serializeHeaders(
  key: string,
  headerName: string,
  pairs: HeaderPair[],
): string {
  const record: Record<string, string> = {};

  const trimmedKey = key.trim();
  const trimmedName = headerName.trim() || "Authorization";
  if (trimmedKey) {
    if (trimmedName.toLowerCase() === "authorization") {
      record[trimmedName] = /^bearer\s+/i.test(trimmedKey)
        ? trimmedKey
        : `Bearer ${trimmedKey}`;
    } else {
      record[trimmedName] = trimmedKey;
    }
  }

  for (const pair of pairs) {
    const pKey = pair.key.trim();
    const pVal = pair.value.trim();
    if (pKey && pVal) {
      record[pKey] = pVal;
    }
  }

  return Object.keys(record).length === 0 ? "" : JSON.stringify(record);
}

/**
 * Renders API key input, saved-header controls, and advanced custom header pairs.
 * When saved headers are indicated, the guidance explains that blank fields keep
 * them unless clearing is selected; an API key or complete header pair replaces the set.
 *
 * @template T - React Hook Form field values type
 * @param props - Form bindings and display options for the authentication fields.
 * @author Maruf Bepary
 */
export function McpHeadersAuthSection<T extends FieldValues>({
  form,
  inputClass,
  headerPlaceholder,
  styled = false,
  isInstalled = false,
  clearHeaders = false,
  onClearHeadersChange,
}: McpHeadersAuthSectionProps<T>) {
  const initial = useMemo(
    () => parseInitialHeaders(form.getValues("headers" as Path<T>)),
    [form.getValues],
  );

  const [apiKey, setApiKey] = useState(initial.apiKey);
  const [keyHeaderName, setKeyHeaderName] = useState(initial.keyHeaderName);
  const [headerPairs, setHeaderPairs] = useState<HeaderPair[]>(initial.pairs);

  function updateSerializedHeaders(
    nextKey: string,
    nextName: string,
    nextPairs: HeaderPair[],
  ) {
    const serialized = serializeHeaders(nextKey, nextName, nextPairs);
    form.setValue("headers" as Path<T>, serialized as PathValue<T, Path<T>>, {
      shouldDirty: true,
      shouldValidate: true,
    });
  }

  function handleApiKeyChange(val: string) {
    setApiKey(val);
    updateSerializedHeaders(val, keyHeaderName, headerPairs);
  }

  function handleHeaderNameChange(val: string) {
    setKeyHeaderName(val);
    updateSerializedHeaders(apiKey, val, headerPairs);
  }

  function handleHeaderPairsChange(pairs: HeaderPair[]) {
    setHeaderPairs(pairs);
    updateSerializedHeaders(apiKey, keyHeaderName, pairs);
  }

  return (
    <div className="space-y-4">
      <FormItem>
        <FormLabel>API Key</FormLabel>
        <FormControl>
          <Input
            type="password"
            placeholder={
              headerPlaceholder ?? "Enter API key or token (e.g. sk-...)"
            }
            value={apiKey}
            onChange={(e) => handleApiKeyChange(e.target.value)}
            className={inputClass}
            autoComplete="off"
          />
        </FormControl>
        <FormDescription className="text-xs">
          {headerPlaceholder ? (
            <>
              {clearHeaders
                ? "Without an API key or a complete header pair, the saved set is removed on save."
                : "Without an API key or a complete header pair, the saved set is kept."}{" "}
              An API key or any complete header pair replaces the entire set.
            </>
          ) : (
            "Enter your secret API key or token used to authenticate requests to this MCP server."
          )}
        </FormDescription>
        {isInstalled && headerPlaceholder && onClearHeadersChange && (
          <div className="flex items-center gap-2 pt-1">
            <Switch
              id="clear-installed-headers"
              checked={clearHeaders}
              onCheckedChange={onClearHeadersChange}
            />
            <label
              htmlFor="clear-installed-headers"
              className="text-muted-foreground cursor-pointer text-xs"
            >
              Clear saved headers on save
            </label>
          </div>
        )}
        <FormMessage />
      </FormItem>

      <Accordion type="single" collapsible className="w-full">
        <AccordionItem value="advanced-headers" className="border-none">
          <AccordionTrigger className="hover:text-foreground text-muted-foreground py-2 text-sm font-medium">
            Advanced Settings
          </AccordionTrigger>
          <AccordionContent className="space-y-4 pt-2">
            <FormItem>
              <FormLabel>Header Name</FormLabel>
              <FormControl>
                <Input
                  placeholder="Authorization"
                  value={keyHeaderName}
                  onChange={(e) => handleHeaderNameChange(e.target.value)}
                  className={inputClass}
                />
              </FormControl>
              <FormDescription className="text-xs">
                HTTP header name for the API key (defaults to Authorization with
                Bearer prefix).
              </FormDescription>
              <FormMessage />
            </FormItem>

            <HeaderPairsEditor
              pairs={headerPairs}
              onChange={handleHeaderPairsChange}
              styled={styled}
            />
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}
