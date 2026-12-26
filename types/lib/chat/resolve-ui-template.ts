/** Resolved UI template ready for expansion into a renderable spec. */
export interface ResolvedUiTemplate {
  id: string;
  name: string;
  description: string;
  spec: string;
  defaultState: Record<string, unknown>;
}
