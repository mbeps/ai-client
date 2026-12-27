import type { HttpRequestNodeData } from "@/types/workflows/workflow";

/** Props for {@link HttpRequestConfig}. */
export interface HttpRequestConfigProps {
  canImportCurl: boolean;
  data: HttpRequestNodeData;
  onChange: (updates: Partial<HttpRequestNodeData>) => void;
}
