/** CLI options for migrating inline base64 tool files from messages to S3. */
export interface MigrateInlineToolFilesOptions {
  apply: boolean;
  batchSize?: number;
}

/** Summary counts emitted after a migration run or dry run. */
export interface MigrateInlineToolFilesSummary {
  scannedMessages: number;
  migratedMessages: number;
  migratedFiles: number;
  bytesMoved: number;
  skippedErrors: number;
}
