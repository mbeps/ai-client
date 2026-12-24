import type { ARTIFACT_TYPES } from "@/config/artifacts";

/**
 * Union of all supported Canvas artifact types.
 *
 * @author Maruf Bepary
 */
export type ArtifactType = (typeof ARTIFACT_TYPES)[number];
