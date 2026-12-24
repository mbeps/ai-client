import type { z } from "zod";
import type {
  conflictStrategySchema,
  dataExportPayloadSchema,
  dataTransferSectionSchema,
  exportDataInputSchema,
  exportedMessageSchema,
  importDataInputSchema,
  portableModelRefSchema,
} from "@/schemas/data-transfer/data-transfer";

export type DataTransferSection = z.infer<typeof dataTransferSectionSchema>;

export type ConflictStrategy = z.infer<typeof conflictStrategySchema>;

export type ExportDataInput = z.infer<typeof exportDataInputSchema>;

export type DataExportPayload = z.infer<typeof dataExportPayloadSchema>;

export type ImportDataInput = z.input<typeof importDataInputSchema>;

export type PortableModelRef = z.infer<typeof portableModelRefSchema>;

export type ExportedChatMessage = z.infer<typeof exportedMessageSchema>;

/** Per-section outcome counts returned by `importData`. */
export interface SectionImportCounts {
  created: number;
  updated: number;
  skipped: number;
}

/** Result summary returned by `importData` (for both dry-run preview and real execution). */
export interface ImportDataSummary {
  dryRun: boolean;
  counts: Record<DataTransferSection, SectionImportCounts>;
  warnings: string[];
}
