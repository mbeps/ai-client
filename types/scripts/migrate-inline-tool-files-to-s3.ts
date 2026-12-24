export interface MigrateInlineToolFilesOptions {
  apply: boolean;
  batchSize?: number;
}

export interface MigrateInlineToolFilesSummary {
  scannedMessages: number;
  migratedMessages: number;
  migratedFiles: number;
  bytesMoved: number;
  skippedErrors: number;
}
