import type { z } from "zod";
import type { RAG_MODES, serverEnvSchema } from "@/config/env";

/**
 * Union type of supported RAG modes.
 */
export type RagMode = (typeof RAG_MODES)[number];

/**
 * Inferred type of validated server-side environment variables.
 *
 * @author Maruf Bepary
 */
export type ServerEnv = z.infer<typeof serverEnvSchema>;

/**
 * Global validated environment configuration type covering all application secrets and URLs.
 *
 * @author Maruf Bepary
 */
export type Env = ServerEnv;
