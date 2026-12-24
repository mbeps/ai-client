/**
 * Options for extracting active canvas artifacts from a thread.
 *
 * @author Maruf Bepary
 */
export interface ExtractCanvasArtifactsOptions {
  /** Maximum number of most recent artifacts to return. Defaults to 2. */
  maxArtifacts?: number;
  /** Maximum character length per artifact content before truncation. Defaults to 20,000. */
  maxContentLength?: number;
}
