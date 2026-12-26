/** Metadata describing a single prop or action parameter in the UI catalog. */
export interface InteractiveUiPropInfo {
  name: string;
  type: string;
  required: boolean;
}

/** Display category grouping interactive UI components in the catalog. */
export type InteractiveUICategory =
  | "Layout"
  | "Display & Data"
  | "Inputs & Actions"
  | "Charts";

/** Catalog metadata and sample spec for a registered interactive UI component. */
export interface InteractiveUiComponentInfo {
  name: string;
  description: string;
  slots: string[];
  props: InteractiveUiPropInfo[];
  sampleSpec: string;
}

/** Catalog metadata for a registered interactive UI action. */
export interface InteractiveUiActionInfo {
  name: string;
  description: string;
  params: InteractiveUiPropInfo[];
}
