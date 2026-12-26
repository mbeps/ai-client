import type { ToolExecutionOptions, ToolSet } from "ai";
import { resolveDownloadToolName } from "@/lib/attachments/resolve-download-tool-name";
import {
  isFileProducerOrMutationTool,
  isStagingTool,
  isToolErrorResult,
} from "@/lib/chat/downloads/tool-name-classifiers";
import { getLogger } from "@/lib/logger";
import type { ChatStreamEvent } from "@/types/chat/chat-stream-event";
import type { CompletedToolRecord } from "@/types/tool/completed-tool-record";

const log = getLogger(["app", "chat", "download-fallback"]);

export const MAX_FALLBACK_DOWNLOADS_PER_TURN = 10;

/**
 * Represents execute tool download fallback params.
 *
 * @author Maruf Bepary
 */
interface ExecuteToolDownloadFallbackParams {
  completedTools: CompletedToolRecord[];
  activeTools: ToolSet;
  toolSourceMap: Record<string, string>;
  emit?: (event: ChatStreamEvent) => Promise<unknown> | undefined;
  abortSignal?: AbortSignal;
  toolApproval?: Record<string, unknown>;
}

const FILE_PATH_ARG_KEYS = [
  "file_path",
  "filePath",
  "filepath",
  "filename",
  "fileName",
  "file_name",
  "output_path",
  "outputPath",
  "output_file",
  "outputFile",
  "path",
] as const;

const SCHEMA_PATH_KEYS = [
  "file_path",
  "path",
  "filePath",
  "filename",
  "fileName",
] as const;

/**
 * Checks if a candidate string looks like a valid filename with an extension.
 *
 * @param candidate - Target candidate
 * @returns The resolved result
 * @author Maruf Bepary
 */
function isValidFilePath(candidate: unknown): candidate is string {
  if (typeof candidate !== "string") return false;
  const trimmed = candidate.trim();
  if (trimmed.length < 3 || trimmed.length > 260) return false;
  // Must contain an extension: e.g. .xlsx, .pdf, .csv, .png
  return /\.[a-zA-Z0-9_-]{1,10}$/.test(trimmed);
}

/**
 * Extracts candidate file path from tool arguments or result.
 *
 * @param record - Target record
 * @returns The resolved result
 * @author Maruf Bepary
 */
function extractFilePathFromRecord(record: unknown): string | null {
  if (!record || typeof record !== "object") return null;
  const obj = record as Record<string, unknown>;

  for (const key of FILE_PATH_ARG_KEYS) {
    const val = obj[key];
    if (isValidFilePath(val)) {
      return val.trim();
    }
  }

  // Check nested structuredContent
  if (obj.structuredContent && typeof obj.structuredContent === "object") {
    const nested = extractFilePathFromRecord(obj.structuredContent);
    if (nested) return nested;
  }

  // Check content array if text parses to JSON
  if (Array.isArray(obj.content)) {
    for (const item of obj.content) {
      if (item && typeof item.text === "string") {
        try {
          const parsed = JSON.parse(item.text);
          const nested = extractFilePathFromRecord(parsed);
          if (nested) return nested;
        } catch {
          // Ignore non-JSON text blocks
        }
      }
    }
  }

  return null;
}

/**
 * Returns the lowercased basename of a file path using forward slashes.
 *
 * @param filePath - Raw file path
 * @returns Normalized filename segment
 */
function getNormalizedBasename(filePath: string): string {
  const segments = filePath.trim().toLowerCase().replace(/\\/g, "/").split("/");
  return segments[segments.length - 1];
}

/**
 * Collects normalized basenames of files that already have a download or inline payload.
 *
 * @param completedTools - Completed tool execution records
 * @returns Set of already-downloaded file basenames
 */
function collectDownloadedBasenames(
  completedTools: CompletedToolRecord[],
): Set<string> {
  const downloaded = new Set<string>();
  for (const tc of completedTools) {
    const isDownload =
      tc.toolName.toLowerCase().includes("download") ||
      tc.toolName.toLowerCase().includes("export");
    if (isDownload && tc.args && typeof tc.args === "object") {
      const callPath = extractFilePathFromRecord(tc.args);
      if (callPath) downloaded.add(getNormalizedBasename(callPath));
    }

    if (tc.result && typeof tc.result === "object") {
      const res = tc.result as Record<string, unknown>;
      const hasContentOrUrl = Boolean(
        res.s3Persisted === true ||
          res.attachmentId ||
          res.file_content ||
          res.fileContent ||
          res.content_base64 ||
          res.base64 ||
          res.file_data ||
          res.url ||
          res.download_url ||
          res.downloadUrl ||
          res.file_url,
      );
      if (hasContentOrUrl) {
        const resPath =
          extractFilePathFromRecord(res) ?? extractFilePathFromRecord(tc.args);
        if (resPath) downloaded.add(getNormalizedBasename(resPath));
      }
    }
  }
  return downloaded;
}

/**
 * Identifies the best download tool available on the given server or active tool set.
 *
 * @param serverName - Target server name
 * @param activeTools - Target active tools
 * @param toolSourceMap - Target tool source map
 * @returns The resolved result
 * @author Maruf Bepary
 */
function findDownloadToolName(
  serverName: string,
  activeTools: ToolSet,
  toolSourceMap: Record<string, string>,
): string | null {
  const serverTools = Object.keys(activeTools).filter(
    (name) => toolSourceMap[name] === serverName,
  );
  return resolveDownloadToolName(serverTools);
}

/**
 * Finds the first schema key matching known path parameters.
 *
 * @param schemaObj - Shape or properties dictionary from tool schema
 * @returns Matching schema key or null
 * @author Maruf Bepary
 */
function findMatchingSchemaKey(schemaObj: unknown): string | null {
  if (!schemaObj || typeof schemaObj !== "object") return null;
  for (const key of SCHEMA_PATH_KEYS) {
    if (key in schemaObj) return key;
  }
  return null;
}

/**
 * Builds the arguments object expected by the download tool.
 *
 * @param tool - Target tool
 * @param filePath - Target file path
 * @param preferredKey - Target preferred key
 * @returns The resolved result
 * @author Maruf Bepary
 */
function buildDownloadToolArgs(
  tool: unknown,
  filePath: string,
  preferredKey?: string,
): Record<string, string> {
  const t = tool as
    | {
        inputSchema?: {
          shape?: unknown;
          properties?: unknown;
          jsonSchema?: { properties?: unknown };
        };
        parameters?: { shape?: unknown; properties?: unknown };
      }
    | null
    | undefined;
  const schemaKey =
    findMatchingSchemaKey(t?.inputSchema?.shape) ??
    findMatchingSchemaKey(t?.inputSchema?.jsonSchema?.properties) ??
    findMatchingSchemaKey(t?.inputSchema?.properties) ??
    findMatchingSchemaKey(t?.parameters?.shape) ??
    findMatchingSchemaKey(t?.parameters?.properties);

  if (schemaKey) {
    return { [schemaKey]: filePath };
  }

  if (preferredKey) {
    return { [preferredKey]: filePath };
  }

  return { file_path: filePath };
}

/** Source server and inferred path argument key for an undownloaded candidate file. */
interface CandidateFile {
  serverName: string;
  argKey?: string;
}

/**
 * Detects which argument key in tool args held the target file path.
 *
 * @param args - Tool arguments
 * @param targetPath - File path to locate
 * @returns Argument key name or undefined
 * @author Maruf Bepary
 */
function findArgKeyForPath(
  args: unknown,
  targetPath: string,
): string | undefined {
  if (!args || typeof args !== "object") return undefined;
  const argsObj = args as Record<string, unknown>;
  return FILE_PATH_ARG_KEYS.find((k) => argsObj[k] === targetPath);
}

/**
 * Gathers candidate undownloaded files across completed tool calls.
 *
 * @param completedTools - Executed tool calls and results
 * @param toolSourceMap - Map of tool names to server sources
 * @returns Map of file paths to candidate metadata
 * @author Maruf Bepary
 */
function collectCandidateFiles(
  completedTools: CompletedToolRecord[],
  toolSourceMap: Record<string, string>,
): Map<string, CandidateFile> {
  const candidateFiles = new Map<string, CandidateFile>();
  const latestStagedByServer = new Map<string, string>();
  const downloadedBasenames = collectDownloadedBasenames(completedTools);

  for (const tc of completedTools) {
    if (isToolErrorResult(tc.result)) continue;

    const serverName = toolSourceMap[tc.toolName] ?? "unknown";

    if (isStagingTool(tc.toolName)) {
      const stagedPath =
        extractFilePathFromRecord(tc.result) ||
        extractFilePathFromRecord(tc.args);
      if (stagedPath) {
        latestStagedByServer.set(serverName, stagedPath);
      }
      continue;
    }

    if (!isFileProducerOrMutationTool(tc.toolName)) continue;

    const pathInArgs = extractFilePathFromRecord(tc.args);
    const pathInResult = extractFilePathFromRecord(tc.result);
    const targetPath =
      pathInResult || pathInArgs || latestStagedByServer.get(serverName);
    if (!targetPath) continue;

    if (!downloadedBasenames.has(getNormalizedBasename(targetPath))) {
      candidateFiles.set(targetPath, {
        serverName,
        argKey: findArgKeyForPath(tc.args, targetPath),
      });
    }
  }

  return candidateFiles;
}

/** Context required to execute a fallback download for a single candidate file. */
interface FallbackDownloadContext {
  filePath: string;
  serverName: string;
  argKey?: string;
  activeTools: ToolSet;
  toolSourceMap: Record<string, string>;
  emit?: (event: ChatStreamEvent) => Promise<unknown> | undefined;
  abortSignal?: AbortSignal;
  toolApproval?: Record<string, unknown>;
}

/**
 * Invokes fallback download for a single candidate file and emits streaming trace events.
 *
 * @param ctx - Context parameters for single file download
 * @returns CompletedToolRecord on success, null on skip or failure
 * @author Maruf Bepary
 */
async function executeSingleFallbackDownload(
  ctx: FallbackDownloadContext,
): Promise<CompletedToolRecord | null> {
  const {
    filePath,
    serverName,
    argKey,
    activeTools,
    toolSourceMap,
    emit,
    abortSignal,
    toolApproval,
  } = ctx;
  if (abortSignal?.aborted) {
    return null;
  }

  const downloadToolName = findDownloadToolName(
    serverName,
    activeTools,
    toolSourceMap,
  );

  if (!downloadToolName) {
    log.debug(
      "No matching download tool found for server {serverName} to download {filePath}",
      { serverName, filePath },
    );
    return null;
  }

  if (toolApproval?.[downloadToolName] === "user-approval") {
    return null;
  }

  const downloadTool = activeTools[downloadToolName];
  if (!downloadTool || typeof downloadTool.execute !== "function") {
    return null;
  }

  const toolArgs = buildDownloadToolArgs(downloadTool, filePath, argKey);
  const fallbackToolCallId = `dl-fallback-${crypto.randomUUID()}`;

  try {
    log.info(
      "Executing fallback file download for {filePath} via {downloadToolName} on {serverName}",
      { filePath, downloadToolName, serverName },
    );

    const opts: ToolExecutionOptions<undefined> = {
      toolCallId: fallbackToolCallId,
      messages: [],
      abortSignal,
      context: undefined,
    };
    const downloadResult = await downloadTool.execute(toolArgs, opts);

    if (!downloadResult) return null;

    const fallbackRecord: CompletedToolRecord = {
      toolCallId: fallbackToolCallId,
      toolName: downloadToolName,
      args: toolArgs,
      result: downloadResult,
      serverName,
    };

    await emit?.({
      type: "tool-call",
      toolCallId: fallbackToolCallId,
      toolName: downloadToolName,
      args: toolArgs,
      serverName,
    });

    await emit?.({
      type: "tool-result",
      toolCallId: fallbackToolCallId,
      toolName: downloadToolName,
      result: downloadResult,
      serverName,
    });

    return fallbackRecord;
  } catch (err) {
    log.warn(
      "Fallback download execution failed for {filePath} via {downloadToolName}: {error}",
      {
        filePath,
        downloadToolName,
        error: err instanceof Error ? err.message : String(err),
      },
    );
    return null;
  }
}

/**
 * Discovers created or mutated file paths across tool calls, checks if a download
 * tool is available on the same server, and executes fallback download when the model
 * omitted retrieving the generated file.
 *
 * Applicable to any tool (Excel MCP, PDF generator, CSV/data exporter, etc.) without
 * hard-coding vendor-specific logic.
 *
 * @param params - Completed tools, active tool registry, source map, and stream emitter.
 * @returns Array of fallback tool records added to completedTools.
 * @author Maruf Bepary
 */
export async function executeToolDownloadFallback(
  params: ExecuteToolDownloadFallbackParams,
): Promise<CompletedToolRecord[]> {
  const {
    completedTools,
    activeTools,
    toolSourceMap,
    emit,
    abortSignal,
    toolApproval,
  } = params;
  if (abortSignal?.aborted) {
    return [];
  }
  const candidateFiles = collectCandidateFiles(completedTools, toolSourceMap);

  if (candidateFiles.size === 0) {
    return [];
  }

  const addedRecords: CompletedToolRecord[] = [];
  let attempted = 0;

  for (const [filePath, { serverName, argKey }] of candidateFiles.entries()) {
    if (attempted >= MAX_FALLBACK_DOWNLOADS_PER_TURN) {
      log.warn(
        "Fallback download cap ({max}) reached; skipping remaining {remaining} files",
        {
          max: MAX_FALLBACK_DOWNLOADS_PER_TURN,
          remaining: candidateFiles.size - attempted,
        },
      );
      break;
    }
    attempted += 1;

    const fallbackRecord = await executeSingleFallbackDownload({
      filePath,
      serverName,
      argKey,
      activeTools,
      toolSourceMap,
      emit,
      abortSignal,
      toolApproval,
    });

    if (fallbackRecord) {
      completedTools.push(fallbackRecord);
      addedRecords.push(fallbackRecord);
    }
  }

  return addedRecords;
}
