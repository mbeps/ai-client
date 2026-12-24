export interface ResolvedUiTemplate {
  id: string;
  name: string;
  description: string;
  spec: string;
  defaultState: Record<string, unknown>;
}
