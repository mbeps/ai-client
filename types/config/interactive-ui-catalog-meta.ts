export interface InteractiveUiPropInfo {
  name: string;
  type: string;
  required: boolean;
}

export type InteractiveUICategory =
  | "Layout"
  | "Display & Data"
  | "Inputs & Actions"
  | "Charts";

export interface InteractiveUiComponentInfo {
  name: string;
  description: string;
  slots: string[];
  props: InteractiveUiPropInfo[];
  sampleSpec: string;
}

export interface InteractiveUiActionInfo {
  name: string;
  description: string;
  params: InteractiveUiPropInfo[];
}
