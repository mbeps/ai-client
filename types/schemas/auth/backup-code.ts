import type { z } from "zod";
import type { backupCodeSchema } from "@/schemas/auth/backup-code";

/**
 * TypeScript type inferred from backupCodeSchema.
 * Used for type-safe form state and API payloads in backup code verification flows.
 * Contains only the backup code field.
 *
 * @author Maruf Bepary
 */
export type BackupCodeForm = z.infer<typeof backupCodeSchema>;
